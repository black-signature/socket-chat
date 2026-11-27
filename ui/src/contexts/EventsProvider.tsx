import { useCallback, useEffect, useRef, useState } from "react";
import {
  EventsContext,
  type MessageHandler,
  type SocketMessage,
} from "./EventsContext";

type PendingRequest = {
  resolve: (message: SocketMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function EventsProvider({ children }: React.PropsWithChildren) {
  const handlers = useRef(new Map<string, Set<MessageHandler>>());
  const socket = useRef<WebSocket | undefined>(undefined);
  const pending = useRef(new Map<string, PendingRequest>());
  const sequence = useRef(0);
  const reconnectSocket = useRef<() => void>(() => {});

  const [connection, setConnection] = useState<{
    connected: boolean;
    connectionId: number;
    closeCode?: number;
  }>({ connected: false, connectionId: 0 });

  const subscribe = useCallback(
    <TPayload,>(
      subjects: string | string[],
      handler: MessageHandler<TPayload>,
    ) => {
      const storedHandler = handler as MessageHandler;
      const names = Array.isArray(subjects) ? subjects : [subjects];
      names.forEach((name) => {
        const subscribers = handlers.current.get(name) ?? new Set();
        subscribers.add(storedHandler);
        handlers.current.set(name, subscribers);
      });
      return () =>
        names.forEach((name) => {
          const subscribers = handlers.current.get(name);
          subscribers?.delete(storedHandler);
          if (!subscribers?.size) handlers.current.delete(name);
        });
    },
    [],
  );

  // Disconnected sends fail immediately: stale actions are never replayed on reconnect.
  const send = useCallback((message: SocketMessage): boolean => {
    const current = socket.current;

    if (
      !current ||
      current.readyState !== WebSocket.OPEN ||
      current.bufferedAmount > 64 * 1024
    )
      return false;
    try {
      current.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  const request = useCallback(
    (message: SocketMessage, timeout = 10_000): Promise<SocketMessage> => {
      if (socket.current?.readyState !== WebSocket.OPEN)
        return Promise.reject(new Error("DISCONNECTED"));

      if (pending.current.size >= 100)
        return Promise.reject(new Error("TOO_MANY_REQUESTS"));

      const requestId = String(++sequence.current);

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.current.delete(requestId);
          reject(new Error("TIMEOUT"));
        }, timeout);

        pending.current.set(requestId, { resolve, reject, timer });

        if (!send({ ...message, requestId })) {
          clearTimeout(timer);
          pending.current.delete(requestId);
          reject(new Error("SEND_FAILED"));
        }
      });
    },
    [send],
  );

  const reconnect = useCallback(() => reconnectSocket.current(), []);

  useEffect(() => {
    let disposed = false;
    let attempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    let connectionTimer: ReturnType<typeof setTimeout>;
    let pingTimer: ReturnType<typeof setInterval>;
    let pongTimer: ReturnType<typeof setTimeout>;
    let pingId: string | undefined;
    const pendingRequests = pending.current;

    const disconnect = (closeCode?: number) => {
      clearTimeout(reconnectTimer);
      clearTimeout(connectionTimer);
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      pingId = undefined;
      const current = socket.current;
      socket.current = undefined;

      if (current) {
        current.onopen =
          current.onmessage =
          current.onclose =
          current.onerror =
            null;
        current.close(1000);
      }

      pendingRequests.forEach(({ timer, reject }) => {
        clearTimeout(timer);
        reject(new Error("DISCONNECTED"));
      });

      pendingRequests.clear();

      setConnection((previous) => ({
        ...previous,
        connected: false,
        closeCode,
      }));
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      clearTimeout(reconnectTimer);
      const delay = Math.min(1000 * 2 ** Math.min(attempts++, 5), 30_000);
      reconnectTimer = setTimeout(connect, delay);
    };

    const restart = () => {
      disconnect();
      scheduleReconnect();
    };

    const connect = () => {
      if (disposed) return;
      let conn: WebSocket;

      try {
        const url = new URL(
          import.meta.env.VITE_WS_URL || "/ws",
          window.location.href,
        );
        if (url.protocol === "http:") url.protocol = "ws:";
        if (url.protocol === "https:") url.protocol = "wss:";
        if (
          !["ws:", "wss:"].includes(url.protocol) ||
          (window.location.protocol === "https:" && url.protocol !== "wss:")
        ) {
          throw new Error("Use a secure WebSocket endpoint on HTTPS pages.");
        }
        conn = new WebSocket(url.href);
      } catch (error) {
        console.error("Unable to connect websocket", error);
        scheduleReconnect();
        return;
      }

      socket.current = conn;
      connectionTimer = setTimeout(restart, 10_000);

      conn.onopen = () => {
        if (disposed || socket.current !== conn) return;
        clearTimeout(connectionTimer);
        setConnection((previous) => ({
          connected: true,
          connectionId: previous.connectionId + 1,
        }));
        pingTimer = setInterval(() => {
          pingId = `ping:${++sequence.current}`;
          if (!send({ subject: "PING", payload: pingId })) return restart();
          pongTimer = setTimeout(restart, 5000);
        }, 10_000);
      };

      conn.onmessage = (event) => {
        if (socket.current !== conn) return;
        let message: SocketMessage;
        try {
          const parsed: unknown = JSON.parse(String(event.data));
          if (
            !parsed ||
            typeof parsed !== "object" ||
            !("subject" in parsed) ||
            typeof parsed.subject !== "string"
          )
            return;
          message = parsed as SocketMessage;
        } catch {
          console.error("Invalid websocket message");
          return;
        }

        if (message.subject === "PONG" && message.payload === pingId) {
          clearTimeout(pongTimer);
          pingId = undefined;
          attempts = 0;
          return;
        }

        const waiting =
          message.requestId && pendingRequests.get(message.requestId);

        if (waiting && message.requestId) {
          clearTimeout(waiting.timer);
          pendingRequests.delete(message.requestId);

          if (message.subject === "ERROR") {
            const payload = message.payload as { reason?: unknown } | undefined;
            waiting.reject(
              new Error(
                typeof payload?.reason === "string"
                  ? payload.reason
                  : "REQUEST_FAILED",
              ),
            );
          } else waiting.resolve(message);
        }

        handlers.current.get(message.subject)?.forEach((handler) => {
          try {
            handler(message);
          } catch (error) {
            console.error("Websocket subscriber failed", error);
          }
        });
      };

      conn.onclose = (event) => {
        if (socket.current !== conn) return;
        disconnect(event.code);
        // AuthProvider discards a superseded/expired token before reopening anonymously.
        if (event.code !== 4001 && event.code !== 4002) scheduleReconnect();
      };

      conn.onerror = () => {
        if (socket.current === conn) restart();
      };
    };

    reconnectSocket.current = restart;
    // Let StrictMode's setup/cleanup cycle finish before opening the initial socket.
    reconnectTimer = setTimeout(connect, 0);
    return () => {
      disposed = true;
      reconnectSocket.current = () => {};
      disconnect();
    };
  }, [send]);

  return (
    <EventsContext.Provider
      value={{ ...connection, subscribe, send, request, reconnect }}
    >
      {children}
    </EventsContext.Provider>
  );
}
