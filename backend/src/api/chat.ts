import { randomBytes, randomUUID } from "node:crypto";

export type SocketMessage = {
  subject: string;
  payload?: unknown;
  requestId?: string;
};

export type Reply = (subject: string, payload?: unknown) => boolean;
export type MessageHandler = (payload: unknown, reply: Reply) => void;

const objectPayload = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === "object"
    ? (payload as Record<string, unknown>)
    : {};

type UserDetails = {
  id: string;
  userName: string;
};

export type SocketLike = {
  readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
};

type Session = { user: UserDetails; expiresAt: number; socket?: SocketLike };
const SESSION_TTL = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 1000;

export function createChatApi(
  send: (socket: SocketLike, message: SocketMessage) => boolean,
) {
  // Sessions are private to this app instance. Public user IDs are not credentials.
  const sessions = new Map<string, Session>();
  const socketSessions = new WeakMap<object, string>();

  const usersList = () =>
    Array.from(sessions.values())
      .filter(
        (session) =>
          session.socket?.readyState === 1 && session.expiresAt > Date.now(),
      )
      .map((session) => session.user);

  const broadcastUsersList = () => {
    const message = { subject: "USERS_LIST", payload: usersList() };

    sessions.forEach((session) => {
      if (session.socket && session.expiresAt > Date.now())
        send(session.socket, message);
    });
  };

  const pruneSessions = () => {
    let changed = false;

    sessions.forEach((session, token) => {
      if (session.expiresAt > Date.now()) return;
      sessions.delete(token);
      session.socket?.close(4002, "Session expired");
      changed = true;
    });

    if (changed) broadcastUsersList();
  };

  const forSocket = (socket: SocketLike) => {
    const isAuthenticated = () => {
      const token = socketSessions.get(socket);
      const session = token ? sessions.get(token) : undefined;

      return (
        !!session && session.socket === socket && session.expiresAt > Date.now()
      );
    };

    const authenticateSession = (
      token: string,
      session: Session,
      reply: Reply,
    ) => {
      const previousSocket = session.socket;
      session.socket = socket;
      socketSessions.set(socket, token);

      // Possession of the private token permits replacing an old connection.
      if (previousSocket && previousSocket !== socket) {
        previousSocket.close(4001, "Session moved to another connection");
      }

      reply("AUTHENTICATED", { user: session.user, token });
      broadcastUsersList();
    };

    const handleAuthenticate: MessageHandler = (value, reply) => {
      if (isAuthenticated()) {
        return reply("ERROR", { reason: "ALREADY_AUTHENTICATED" });
      }

      pruneSessions();

      const payload = objectPayload(value);
      if (
        typeof payload.userName !== "string" ||
        !payload.userName.trim() ||
        payload.userName.trim().length > 100 ||
        "id" in payload ||
        "token" in payload
      ) {
        return reply("ERROR", { reason: "INVALID_USER_DETAILS" });
      }

      if (sessions.size >= MAX_SESSIONS) {
        return reply("ERROR", { reason: "SERVER_BUSY" });
      }

      const token = randomBytes(32).toString("hex");
      const session: Session = {
        user: { id: randomUUID(), userName: payload.userName.trim() },
        expiresAt: Date.now() + SESSION_TTL,
      };

      sessions.set(token, session);
      authenticateSession(token, session, reply);
    };

    const handleResumeSession: MessageHandler = (value, reply) => {
      if (isAuthenticated())
        return reply("ERROR", { reason: "ALREADY_AUTHENTICATED" });
      pruneSessions();
      const { token } = objectPayload(value);
      const session =
        typeof token === "string" ? sessions.get(token) : undefined;
      if (typeof token !== "string" || !session)
        return reply("ERROR", { reason: "INVALID_SESSION" });
      authenticateSession(token, session, reply);
    };

    const handleLogout: MessageHandler = (value, reply) => {
      const payload = objectPayload(value);
      const token = socketSessions.get(socket);
      // Token-based revocation also works if resume has not completed yet.
      const logoutToken =
        typeof payload.token === "string" ? payload.token : token;
      if (token && logoutToken !== token)
        return reply("ERROR", { reason: "UNAUTHORIZED" });
      const revoked = logoutToken ? sessions.get(logoutToken) : undefined;
      if (!logoutToken || !revoked)
        return reply("ERROR", { reason: "INVALID_SESSION" });
      sessions.delete(logoutToken);
      if (revoked.socket && revoked.socket !== socket)
        revoked.socket.close(4002, "Signed out");
      socketSessions.delete(socket);
      reply("LOGGED_OUT");
      broadcastUsersList();
    };

    const handleUsersListRequest: MessageHandler = (_payload, reply) => {
      if (!isAuthenticated()) return reply("ERROR", { reason: "UNAUTHORIZED" });
      reply("USERS_LIST", usersList());
    };

    const handlePing: MessageHandler = (payload, reply) => {
      reply("PONG", payload);
    };

    const disconnect = () => {
      const token = socketSessions.get(socket);
      const session = token ? sessions.get(token) : undefined;
      if (!session || session.socket !== socket) return;
      session.socket = undefined;
      socketSessions.delete(socket);
      broadcastUsersList();
    };

    return {
      handleAuthenticate,
      handleResumeSession,
      handleLogout,
      handleUsersListRequest,
      handlePing,
      isAuthenticated,
      disconnect,
    };
  };

  return { forSocket, pruneSessions, clearSessions: () => sessions.clear() };
}
