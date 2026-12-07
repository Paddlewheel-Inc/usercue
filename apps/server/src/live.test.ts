import { expect, test } from "bun:test";
import { LIVE_PATH } from "@usercue/shared";
import { Hono } from "hono";
import {
  announceChanges,
  liveArea,
  liveSocket,
  sameHostOrigin,
  serveLive,
  staffOnlyChange,
} from "./live";

test("maps changed paths to the area to refetch", () => {
  expect(liveArea("/api/posts/3/comments")).toBe("posts");
  expect(liveArea("/api/v1/changelog/2/reactions")).toBe("changelog");
  expect(liveArea("/api/integrations/import/posts")).toBe("posts");
  expect(liveArea("/api/inbound/resend")).toBe("posts");
  expect(liveArea("/api/auth/login")).toBeNull();
});

test("tells open sockets about successful changes only", async () => {
  const app = new Hono()
    .use(announceChanges)
    .post("/api/tags", (c) => c.json({ error: "No" }, 400))
    .get("/api/tags", (c) => c.json([]))
    .post("/api/posts", (c) => c.json({ id: 1 }, 201));
  const server = Bun.serve({ port: 0, fetch: serveLive(app.fetch), websocket: liveSocket });
  try {
    const socket = new WebSocket(new URL(LIVE_PATH, server.url.href.replace("http", "ws")));
    const message = new Promise<string>((resolve) => {
      socket.onmessage = (event) => resolve(String(event.data));
    });
    await new Promise((resolve) => {
      socket.onopen = resolve;
    });
    await fetch(new URL("/api/tags", server.url), { method: "POST" });
    await fetch(new URL("/api/tags", server.url));
    await fetch(new URL("/api/posts", server.url), { method: "POST" });
    expect(JSON.parse(await message)).toEqual({ area: "posts" });
    socket.close();
  } finally {
    server.stop(true);
  }
});

test("sends a burst of changes once, then once more after it", async () => {
  const app = new Hono().use(announceChanges).post("/api/boards", (c) => c.json({ ok: true }));
  const server = Bun.serve({ port: 0, fetch: serveLive(app.fetch), websocket: liveSocket });
  try {
    const socket = new WebSocket(new URL(LIVE_PATH, server.url.href.replace("http", "ws")));
    const messages: string[] = [];
    socket.onmessage = (event) => messages.push(String(event.data));
    await new Promise((resolve) => {
      socket.onopen = resolve;
    });
    for (let i = 0; i < 5; i++) await fetch(new URL("/api/boards", server.url), { method: "POST" });
    await Bun.sleep(1300);
    expect(messages).toEqual([
      JSON.stringify({ area: "boards" }),
      JSON.stringify({ area: "boards" }),
    ]);
    socket.close();
  } finally {
    server.stop(true);
  }
});

test("keeps staff-only changes off the public live channel", () => {
  expect(staffOnlyChange("/api/tasks")).toBe(true);
  expect(staffOnlyChange("/api/tasks/4/comments")).toBe(true);
  expect(staffOnlyChange("/api/posts/12/notes")).toBe(true);
  expect(staffOnlyChange("/api/posts/12/notes/3")).toBe(true);
  expect(staffOnlyChange("/api/posts/12/comments")).toBe(false);
  expect(staffOnlyChange("/api/posts")).toBe(false);
  expect(staffOnlyChange("/api/reports")).toBe(true);
  expect(staffOnlyChange("/api/v1/reports/resolve")).toBe(true);
  expect(liveArea("/api/reports/resolve")).toBe("reports");
});

test("never sends report changes to public sockets", async () => {
  const app = new Hono()
    .use(announceChanges)
    .post("/api/reports", (c) => c.json({ ok: true }, 201))
    .post("/api/v1/reports/resolve", (c) => c.json({ ok: true }))
    .post("/api/changelog", (c) => c.json({ ok: true }, 201));
  const server = Bun.serve({ port: 0, fetch: serveLive(app.fetch), websocket: liveSocket });
  try {
    const socket = new WebSocket(new URL(LIVE_PATH, server.url.href.replace("http", "ws")));
    const message = new Promise<string>((resolve) => {
      socket.onmessage = (event) => resolve(String(event.data));
    });
    await new Promise((resolve) => {
      socket.onopen = resolve;
    });
    await fetch(new URL("/api/reports", server.url), { method: "POST" });
    await fetch(new URL("/api/v1/reports/resolve", server.url), { method: "POST" });
    await fetch(new URL("/api/changelog", server.url), { method: "POST" });
    expect(JSON.parse(await message)).toEqual({ area: "changelog" });
    socket.close();
  } finally {
    server.stop(true);
  }
});

test("only accepts live connections from the same host", () => {
  expect(sameHostOrigin(null, "feedback.example.com")).toBe(true);
  expect(sameHostOrigin("https://feedback.example.com", "feedback.example.com")).toBe(true);
  expect(sameHostOrigin("https://evil.example", "feedback.example.com")).toBe(false);
  expect(sameHostOrigin("null", "feedback.example.com")).toBe(false);
});
