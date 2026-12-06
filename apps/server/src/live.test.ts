import { expect, test } from "bun:test";
import { LIVE_PATH } from "@usercue/shared";
import { Hono } from "hono";
import { announceChanges, liveArea, liveSocket, serveLive } from "./live";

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
