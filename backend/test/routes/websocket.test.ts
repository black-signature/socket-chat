import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import fp from "fastify-plugin";
import appPlugin from "../../src/app";

async function setup(t: TestContext) {
  const app = Fastify();
  await app.register(fp(appPlugin));
  await app.ready();
  const clients: Awaited<ReturnType<typeof app.injectWS>>[] = [];
  t.after(async () => {
    clients.forEach((client) => client.terminate());
    app.websocketServer.clients.forEach((socket: { terminate(): void }) => socket.terminate());
    await app.close();
  });
  const connect = async () => {
    const socket = await app.injectWS("/ws");
    clients.push(socket);
    let sequence = 0;
    const request = (subject: string, payload?: unknown) => {
      const requestId = String(++sequence);
      return new Promise<{ subject: string; payload: any }>((resolve, reject) => {
        const timer = setTimeout(() => {
          socket.off("message", receive);
          reject(new Error(`Timed out waiting for ${subject}`));
        }, 1000);
        const receive = (raw: { toString(): string }) => {
          const message = JSON.parse(raw.toString());
          if (message.requestId !== requestId) return;
          clearTimeout(timer);
          socket.off("message", receive);
          resolve(message);
        };
        socket.on("message", receive);
        socket.send(JSON.stringify({ subject, payload, requestId }));
      });
    };
    return { socket, request };
  };
  return { app, connect };
}

test("private credentials prevent identity takeover and unauthenticated user enumeration", async (t) => {
  const { connect } = await setup(t);
  const alice = await connect();
  const attacker = await connect();
  const auth = await alice.request("AUTHENTICATE", { userName: " Alice " });
  assert.equal(auth.subject, "AUTHENTICATED");
  assert.equal(auth.payload.user.userName, "Alice");
  assert.match(auth.payload.token, /^[a-f0-9]{64}$/);
  assert.equal((await attacker.request("REQUEST_USERS_LIST")).payload.reason, "UNAUTHORIZED");
  assert.equal((await attacker.request("AUTHENTICATE", { ...auth.payload.user })).payload.reason, "INVALID_USER_DETAILS");
  assert.equal((await attacker.request("RESUME_SESSION", { token: auth.payload.user.id })).payload.reason, "INVALID_SESSION");
  const list = await alice.request("REQUEST_USERS_LIST");
  assert.deepEqual(list.payload, [auth.payload.user]);
  assert.equal(JSON.stringify(list).includes(auth.payload.token), false);
});

test("a token resumes the same identity, replacing the previous connection safely", async (t) => {
  const { app, connect } = await setup(t);
  const old = await connect();
  const auth = await old.request("AUTHENTICATE", { userName: "Alice" });
  const oldServer = [...app.websocketServer.clients][0];
  const replacement = await connect();
  const closed = new Promise<number>((resolve) => old.socket.once("close", resolve));
  const resumed = await replacement.request("RESUME_SESSION", { token: auth.payload.token });
  assert.deepEqual(resumed.payload, auth.payload);
  assert.equal(await closed, 4001);
  // End the old injected stream to exercise its server-side close handler.
  oldServer.terminate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual((await replacement.request("REQUEST_USERS_LIST")).payload, [auth.payload.user]);
});

test("disconnect removes presence while retaining the credential for reconnect", async (t) => {
  const { app, connect } = await setup(t);
  const first = await connect();
  const auth = await first.request("AUTHENTICATE", { userName: "Alice" });
  const firstServer = [...app.websocketServer.clients][0];
  const closed = new Promise((resolve) => firstServer.once("close", resolve));
  firstServer.terminate();
  await closed;
  const observer = await connect();
  const observerAuth = await observer.request("AUTHENTICATE", { userName: "Bob" });
  assert.deepEqual((await observer.request("REQUEST_USERS_LIST")).payload, [observerAuth.payload.user]);
  const next = await connect();
  assert.deepEqual((await next.request("RESUME_SESSION", { token: auth.payload.token })).payload, auth.payload);
  assert.equal((await observer.request("REQUEST_USERS_LIST")).payload.length, 2);
});

test("logout revokes the credential and removes presence immediately", async (t) => {
  const { connect } = await setup(t);
  const alice = await connect();
  const auth = await alice.request("AUTHENTICATE", { userName: "Alice" });
  assert.equal((await alice.request("LOGOUT", { token: auth.payload.token })).subject, "LOGGED_OUT");
  assert.equal((await alice.request("REQUEST_USERS_LIST")).payload.reason, "UNAUTHORIZED");
  const next = await connect();
  assert.equal((await next.request("RESUME_SESSION", { token: auth.payload.token })).payload.reason, "INVALID_SESSION");
  await next.request("AUTHENTICATE", { userName: "Bob" });
  assert.deepEqual((await next.request("REQUEST_USERS_LIST")).payload.map((user: { userName: string }) => user.userName), ["Bob"]);
});

test("sessions are isolated between app instances", async (t) => {
  const first = await setup(t);
  const second = await setup(t);
  const alice = await first.connect();
  const auth = await alice.request("AUTHENTICATE", { userName: "Alice" });
  const other = await second.connect();
  assert.equal((await other.request("RESUME_SESSION", { token: auth.payload.token })).payload.reason, "INVALID_SESSION");
});

test("heartbeat replies and name validation do not require a session", async (t) => {
  const { connect } = await setup(t);
  const client = await connect();
  assert.deepEqual(await client.request("PING", "nonce"), { subject: "PONG", payload: "nonce", requestId: "1" });
  for (const userName of ["", "   ", "a".repeat(101), 123]) {
    assert.equal((await client.request("AUTHENTICATE", { userName })).payload.reason, "INVALID_USER_DETAILS");
  }
});

test("expired credentials are rejected even before the cleanup interval runs", async (t) => {
  const { connect } = await setup(t);
  const client = await connect();
  const auth = await client.request("AUTHENTICATE", { userName: "Alice" });
  const future = Date.now() + 24 * 60 * 60 * 1000 + 1;
  t.mock.method(Date, "now", () => future);
  const next = await connect();
  assert.equal((await next.request("RESUME_SESSION", { token: auth.payload.token })).payload.reason, "INVALID_SESSION");
});

test("server heartbeat terminates a connection that never answers pong", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { app, connect } = await setup(t);
  const client = await connect();
  await client.request("AUTHENTICATE", { userName: "Alice" });
  const serverSocket = [...app.websocketServer.clients][0];
  // Suppress delivery to simulate a peer that cannot receive or answer the ping.
  const ping = t.mock.method(serverSocket, "ping", () => {});
  const closed = new Promise((resolve) => serverSocket.once("close", resolve));
  t.mock.timers.tick(30_000);
  assert.equal(ping.mock.callCount(), 1);
  t.mock.timers.tick(30_000);
  await closed;
  assert.equal(serverSocket.readyState, 3);
});
