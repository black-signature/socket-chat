import { join } from "node:path";
import {
  createChatApi,
  type MessageHandler,
  type Reply,
  type SocketLike,
  type SocketMessage,
} from "./api/chat";
import AutoLoad, { AutoloadPluginOptions } from "@fastify/autoload";
import websocket from "@fastify/websocket";
import { FastifyPluginAsync, FastifyServerOptions } from "fastify";

export interface AppOptions
  extends FastifyServerOptions, Partial<AutoloadPluginOptions> {}
// Pass --options via CLI arguments in command to enable these options.
const options: AppOptions = {};

const send = (socket: SocketLike, message: SocketMessage): boolean => {
  if (socket.readyState !== 1) return false;

  try {
    socket.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
};

const app: FastifyPluginAsync<AppOptions> = async (
  fastify,
  opts,
): Promise<void> => {
  await fastify.register(websocket, { options: { maxPayload: 16 * 1024 } });
  const api = createChatApi(send);

  const cleanupTimer = setInterval(api.pruneSessions, 60_000);
  cleanupTimer.unref();

  fastify.addHook("onClose", async () => {
    clearInterval(cleanupTimer);
    api.clearSessions();
  });

  fastify.get("/ws", { websocket: true }, (socket) => {
    // Also detect vanished clients on the server so presence is eventually removed.
    let alive = true;

    socket.on("pong", () => {
      alive = true;
    });

    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 30_000);

    heartbeat.unref();

    const {
      handleAuthenticate,
      handleResumeSession,
      handleLogout,
      handleUsersListRequest,
      handlePing,
      isAuthenticated,
      disconnect,
    } = api.forSocket(socket);

    const handlers = new Map<string, MessageHandler>([
      ["AUTHENTICATE", handleAuthenticate],
      ["RESUME_SESSION", handleResumeSession],
      ["LOGOUT", handleLogout],
      ["REQUEST_USERS_LIST", handleUsersListRequest],
      ["PING", handlePing],
    ]);

    socket.on("message", (rawMessage: unknown) => {
      let message: SocketMessage;

      try {
        const parsed: unknown = JSON.parse(String(rawMessage));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error();

        message = parsed as SocketMessage;

        if (
          typeof message.subject !== "string" ||
          (message.requestId !== undefined &&
            (typeof message.requestId !== "string" ||
              message.requestId.length > 100))
        )
          throw new Error();
      } catch {
        send(socket, {
          subject: "ERROR",
          payload: { reason: "INVALID_MESSAGE" },
        });
        return;
      }
      const { subject, payload, requestId } = message;
      const reply: Reply = (subject, payload) =>
        send(socket, { subject, payload, requestId });

      const handler = handlers.get(subject);
      if (handler) {
        handler(payload, reply);
      } else {
        reply("ERROR", {
          reason: isAuthenticated() ? "UNKNOWN_SUBJECT" : "UNAUTHORIZED",
        });
      }
    });

    socket.on("close", () => {
      clearInterval(heartbeat);
      disconnect();
    });

    socket.on("error", (error: unknown) => {
      fastify.log.error(error);
    });
  });

  // Do not touch the following lines

  // This loads all plugins defined in plugins
  // those should be support plugins that are reused
  // through your application
  // eslint-disable-next-line no-void
  void fastify.register(AutoLoad, {
    dir: join(__dirname, "plugins"),
    options: opts,
  });

  // This loads all plugins defined in routes
  // define your routes in one of these
  // eslint-disable-next-line no-void
  void fastify.register(AutoLoad, {
    dir: join(__dirname, "routes"),
    options: opts,
  });
};

export default app;
export { app, options };
