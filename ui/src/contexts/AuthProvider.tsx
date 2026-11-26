import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { AuthContext, type UserDetails } from "./AuthContext";
import type { SocketMessage } from "./EventsContext";
import { useEventsContext } from "../hooks/useEventsContext";

type Session = { user: UserDetails; token: string };
const STORAGE_KEY = "chat-session";

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Session;

  return (
    typeof candidate.token === "string" &&
    /^[a-f0-9]{64}$/.test(candidate.token) &&
    typeof candidate.user?.id === "string" &&
    !!candidate.user.id.trim() &&
    typeof candidate.user?.userName === "string" &&
    !!candidate.user.userName.trim() &&
    candidate.user.userName.length <= 100
  );
}

function readSession(): Session | undefined {
  try {
    const stored: unknown = JSON.parse(
      window.sessionStorage.getItem(STORAGE_KEY) ?? "null",
    );
    return isSession(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

function errorMessage(error: unknown): string {
  switch (error instanceof Error ? error.message : "") {
    case "INVALID_SESSION":
      return "Your session has expired. Please sign in again.";
    case "INVALID_USER_DETAILS":
      return "Enter a name between 1 and 100 characters.";
    case "SERVER_BUSY":
      return "The server is busy. Please try again later.";
    case "TIMEOUT":
      return "The server did not respond. Please try again.";
    case "DISCONNECTED":
      return "Connection lost. Please wait for reconnection.";
    default:
      return "Unable to complete sign-in. Please try again.";
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const { connected, connectionId, closeCode, request, reconnect } =
    useEventsContext();
  const [session, setSession] = useState<Session | undefined>(readSession);
  const [authenticatedConnection, setAuthenticatedConnection] = useState<
    number | undefined
  >();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const operation = useRef(0);
  const inFlight = useRef(false);
  const resumeAttempt = useRef(0);
  const sessionReady =
    !!session && connected && authenticatedConnection === connectionId;

  const forget = useCallback(() => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* Storage may be disabled. */
    }
    setSession(undefined);
    setAuthenticatedConnection(undefined);
  }, []);

  const authenticate = useCallback(
    async (
      message: SocketMessage,
      targetConnection: number,
    ): Promise<boolean> => {
      const attempt = ++operation.current;
      inFlight.current = true;

      setBusy(true);
      setError(undefined);
      setAuthenticatedConnection(undefined);

      try {
        const reply = await request(message);

        if (attempt !== operation.current) return false;

        if (reply.subject !== "AUTHENTICATED" || !isSession(reply.payload)) {
          throw new Error("INVALID_RESPONSE");
        }

        try {
          window.sessionStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(reply.payload),
          );
        } catch {
          setError(
            "Signed in, but this browser cannot remember your session after a refresh.",
          );
        }
        setSession(reply.payload);
        setAuthenticatedConnection(targetConnection);
        return true;
      } catch (failure) {
        if (attempt !== operation.current) return false;
        if (failure instanceof Error && failure.message === "INVALID_SESSION") {
          forget();
        }

        setError(errorMessage(failure));

        // A disconnect already schedules reconnect. Only uncertain outcomes need a fresh socket.
        if (
          !(failure instanceof Error) ||
          ["TIMEOUT", "SEND_FAILED", "INVALID_RESPONSE"].includes(
            failure.message,
          )
        )
          reconnect();
        return false;
      } finally {
        if (attempt === operation.current) {
          inFlight.current = false;
          setBusy(false);
        }
      }
    },
    [request, reconnect, forget],
  );

  useEffect(() => {
    if (!session) return;

    // Defer the handshake so StrictMode cannot send it twice during effect replay.
    const timer = setTimeout(() => {
      if (closeCode === 4001 || closeCode === 4002) {
        operation.current++;
        inFlight.current = false;
        setBusy(false);
        forget();
        setError(
          closeCode === 4001
            ? "This session was opened in another tab. Please sign in again."
            : "Your session has ended. Please sign in again.",
        );
        reconnect();
      } else if (
        connected &&
        !sessionReady &&
        !inFlight.current &&
        resumeAttempt.current !== connectionId
      ) {
        resumeAttempt.current = connectionId;
        void authenticate(
          { subject: "RESUME_SESSION", payload: { token: session.token } },
          connectionId,
        );
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [
    session,
    connected,
    connectionId,
    closeCode,
    sessionReady,
    busy,
    authenticate,
    forget,
    reconnect,
  ]);

  useEffect(
    () => () => {
      // Ignore responses that arrive after unmount, including StrictMode's cleanup cycle.
      operation.current++;
      inFlight.current = false;
    },
    [],
  );

  const login = useCallback(
    async (name: string): Promise<boolean> => {
      if (inFlight.current || session) return false;
      const userName = name.trim();
      if (!userName || userName.length > 100) {
        setError("Enter a name between 1 and 100 characters.");
        return false;
      }
      return authenticate(
        { subject: "AUTHENTICATE", payload: { userName } },
        connectionId,
      );
    },
    [session, authenticate, connectionId],
  );

  const logout = useCallback(async () => {
    const attempt = ++operation.current;
    inFlight.current = true;
    forget();
    setBusy(true);
    setError(undefined);
    try {
      if (connected) {
        await request(
          {
            subject: "LOGOUT",
            payload: session ? { token: session.token } : undefined,
          },
          3000,
        );
      }
    } catch {
      /* An unreachable credential expires server-side; closing removes presence. */
    } finally {
      if (attempt === operation.current) {
        reconnect();
        inFlight.current = false;
        setBusy(false);
      }
    }
  }, [session, connected, request, reconnect, forget]);

  return (
    <AuthContext.Provider
      value={{
        isLoggedIn: !!session,
        userDetails: session?.user,
        initial: session?.user.userName.charAt(0).toUpperCase(),
        sessionReady,
        busy,
        error,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
