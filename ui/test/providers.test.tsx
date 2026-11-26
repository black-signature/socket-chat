import { StrictMode, type PropsWithChildren } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventsProvider } from "../src/contexts/EventsProvider";
import { AuthProvider } from "../src/contexts/AuthProvider";
import { useEventsContext } from "../src/hooks/useEventsContext";
import { useAuthContext } from "../src/hooks/useAuthContext";
import type { SocketMessage } from "../src/contexts/EventsContext";

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  bufferedAmount = 0;
  sent: SocketMessage[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) { this.url = url; FakeSocket.instances.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  remoteClose(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  receive(message: SocketMessage) { this.onmessage?.({ data: JSON.stringify(message) }); }
  reply(subject: string, payload?: unknown) {
    this.receive({ subject, payload, requestId: this.sent.at(-1)?.requestId });
  }
}

const savedSession = { user: { id: "server-id", userName: "Alice" }, token: "a".repeat(64) };
const lastSocket = () => FakeSocket.instances.at(-1)!;

function Providers({ children }: PropsWithChildren) {
  return <StrictMode><EventsProvider><AuthProvider>{children}</AuthProvider></EventsProvider></StrictMode>;
}

function mount(stored?: string) {
  if (stored) sessionStorage.setItem("chat-session", stored);
  const hook = renderHook(() => ({ events: useEventsContext(), auth: useAuthContext() }), { wrapper: Providers });
  act(() => vi.advanceTimersByTime(0));
  return hook;
}

async function tick(ms: number) {
  await act(async () => { vi.advanceTimersByTime(ms); });
}

async function open(socket = lastSocket()) {
  await act(async () => socket.open());
  // Allow AuthProvider's deferred resume effect to run after the connection render.
  await tick(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubEnv("VITE_WS_URL", "");
  FakeSocket.instances = [];
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("EventsProvider", () => {
  it("opens only one socket under StrictMode and cleans up on unmount", async () => {
    const { result, unmount } = mount();
    expect(FakeSocket.instances).toHaveLength(1);
    const socket = lastSocket();
    await open(socket);
    expect(result.current.events.connected).toBe(true);
    unmount();
    expect(socket.readyState).toBe(3);
    await tick(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("fails disconnected sends immediately without replaying them", async () => {
    const { result } = mount();
    expect(result.current.events.send({ subject: "AUTHENTICATE" })).toBe(false);
    await expect(result.current.events.request({ subject: "AUTHENTICATE" })).rejects.toThrow("DISCONNECTED");
    await open();
    expect(lastSocket().sent).toEqual([]);
  });

  it("waits for matching acknowledgements and expires requests", async () => {
    const { result } = mount();
    await open();
    const request = result.current.events.request({ subject: "REQUEST_USERS_LIST" }, 100);
    const expired = expect(request).rejects.toThrow("TIMEOUT");
    lastSocket().receive({ subject: "USERS_LIST", requestId: "unrelated" });
    await tick(100);
    await expired;
  });

  it("bounds pending requests and rejects them when the socket disconnects", async () => {
    const { result } = mount();
    await open();
    const requests = Array.from({ length: 100 }, () =>
      expect(result.current.events.request({ subject: "WAIT" })).rejects.toThrow("DISCONNECTED"));
    await expect(result.current.events.request({ subject: "WAIT" })).rejects.toThrow("TOO_MANY_REQUESTS");
    await act(async () => lastSocket().remoteClose());
    await Promise.all(requests);
    expect(result.current.events.connected).toBe(false);
  });

  it("reconnects when the peer fails to answer a heartbeat", async () => {
    const { result } = mount();
    const socket = lastSocket();
    await open();
    await tick(10_000);
    expect(socket.sent.at(-1)?.subject).toBe("PING");
    await tick(5000);
    expect(result.current.events.connected).toBe(false);
    expect(socket.readyState).toBe(3);
    await tick(1000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("accepts a matching pong but rejects stale heartbeat replies", async () => {
    const { result } = mount();
    await open();
    const socket = lastSocket();
    await tick(10_000);
    socket.receive({ subject: "PONG", payload: socket.sent.at(-1)?.payload });
    await tick(5000);
    expect(result.current.events.connected).toBe(true);
    await tick(5000);
    socket.receive({ subject: "PONG", payload: "old nonce" });
    await tick(5000);
    expect(result.current.events.connected).toBe(false);
  });

  it("isolates subscriber failures and supports unsubscribe", async () => {
    const { result } = mount();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const receive = vi.fn();
    result.current.events.subscribe("USERS_LIST", () => { throw new Error("Subscriber failed"); });
    const unsubscribe = result.current.events.subscribe("USERS_LIST", receive);
    await open();
    lastSocket().receive({ subject: "USERS_LIST", payload: [] });
    expect(receive).toHaveBeenCalledTimes(1);
    unsubscribe();
    lastSocket().receive({ subject: "USERS_LIST", payload: [] });
    expect(receive).toHaveBeenCalledTimes(1);
  });

  it("uses the page origin by default and supports an explicit secure endpoint", () => {
    const first = mount();
    expect(lastSocket().url).toBe(new URL("/ws", window.location.href).href.replace(/^http/, "ws"));
    first.unmount();
    vi.stubEnv("VITE_WS_URL", "wss://api.example.test/ws");
    mount();
    expect(lastSocket().url).toBe("wss://api.example.test/ws");
  });
});

describe("AuthProvider", () => {
  it("waits for sign-in acknowledgement and prevents duplicate submissions", async () => {
    const { result } = mount();
    await open();
    let login!: Promise<boolean>;
    await act(async () => {
      login = result.current.auth.login(" Alice ");
      expect(await result.current.auth.login("Bob")).toBe(false);
    });
    const socket = lastSocket();
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0].payload).toEqual({ userName: "Alice" });
    expect(result.current.auth.isLoggedIn).toBe(false);
    expect(result.current.auth.busy).toBe(true);
    expect(sessionStorage.getItem("chat-session")).toBeNull();
    await act(async () => {
      socket.reply("AUTHENTICATED", savedSession);
      expect(await login).toBe(true);
    });
    expect(result.current.auth.sessionReady).toBe(true);
    expect(result.current.auth.busy).toBe(false);
    expect(JSON.parse(sessionStorage.getItem("chat-session")!)).toEqual(savedSession);
    await tick(0);
    expect(socket.sent).toHaveLength(1);
  });

  it("restores a stored session and reauthenticates after reconnect", async () => {
    const { result } = mount(JSON.stringify(savedSession));
    expect(result.current.auth.isLoggedIn).toBe(true);
    expect(result.current.auth.sessionReady).toBe(false);
    await open();
    const socket = lastSocket();
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({ subject: "RESUME_SESSION", payload: { token: savedSession.token } });
    await act(async () => socket.reply("AUTHENTICATED", savedSession));
    expect(result.current.auth.sessionReady).toBe(true);
    await act(async () => socket.remoteClose());
    expect(result.current.auth.sessionReady).toBe(false);
    expect(result.current.auth.isLoggedIn).toBe(true);
    await tick(1000);
    await open();
    expect(lastSocket().sent[0].subject).toBe("RESUME_SESSION");
    expect(result.current.auth.sessionReady).toBe(false);
    await act(async () => lastSocket().reply("AUTHENTICATED", savedSession));
    expect(result.current.auth.sessionReady).toBe(true);
    expect(result.current.auth.userDetails).toEqual(savedSession.user);
  });

  it("revokes on logout and ignores an authentication response arriving afterwards", async () => {
    const { result } = mount(JSON.stringify(savedSession));
    await open();
    const socket = lastSocket();
    const resumeId = socket.sent[0].requestId;
    let logout!: Promise<void>;
    act(() => { logout = result.current.auth.logout(); });
    expect(result.current.auth.isLoggedIn).toBe(false);
    expect(sessionStorage.getItem("chat-session")).toBeNull();
    expect(socket.sent.at(-1)).toMatchObject({ subject: "LOGOUT", payload: { token: savedSession.token } });
    await act(async () => socket.receive({ subject: "AUTHENTICATED", payload: savedSession, requestId: resumeId }));
    expect(result.current.auth.isLoggedIn).toBe(false);
    await act(async () => { socket.reply("LOGGED_OUT"); await logout; });
    expect(result.current.auth.busy).toBe(false);
    expect(sessionStorage.getItem("chat-session")).toBeNull();
    expect(socket.readyState).toBe(3);
  });

  it("clears expired sessions and surfaces rejected sign-ins", async () => {
    const { result } = mount(JSON.stringify(savedSession));
    await open();
    await act(async () => lastSocket().reply("ERROR", { reason: "INVALID_SESSION" }));
    expect(result.current.auth.isLoggedIn).toBe(false);
    expect(sessionStorage.getItem("chat-session")).toBeNull();
    let login!: Promise<boolean>;
    act(() => { login = result.current.auth.login("Alice"); });
    await act(async () => {
      lastSocket().reply("ERROR", { reason: "SERVER_BUSY" });
      expect(await login).toBe(false);
    });
    expect(result.current.auth.sessionReady).toBe(false);
    expect(result.current.auth.error).toMatch(/busy/);
  });

  it.each(["{bad JSON", JSON.stringify({ user: { id: "", userName: "" } })])("ignores invalid stored data: %s", (stored) => {
    const { result } = mount(stored);
    expect(result.current.auth.isLoggedIn).toBe(false);
  });

  it("starts signed out when browser storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage denied"); });
    const { result } = mount();
    expect(result.current.auth.isLoggedIn).toBe(false);
  });

  it("discards a replaced session before opening an anonymous connection", async () => {
    const { result } = mount(JSON.stringify(savedSession));
    await open();
    await act(async () => lastSocket().reply("AUTHENTICATED", savedSession));
    await act(async () => lastSocket().remoteClose(4001));
    await tick(0);
    expect(result.current.auth.isLoggedIn).toBe(false);
    expect(sessionStorage.getItem("chat-session")).toBeNull();
    await tick(1000);
    await open();
    expect(lastSocket().sent).toEqual([]);
  });
});
