import { LIVE_AREAS, LIVE_PATH, type LiveArea } from "@usercue/shared";
import type { Server, WebSocketHandler } from "bun";
import { createMiddleware } from "hono/factory";
import { env } from "./env";

const TOPIC = "live";
const READS = new Set(["GET", "HEAD", "OPTIONS"]);

let server: Server<undefined> | null = null;

export function liveArea(path: string): LiveArea | null {
  const [first, second] = path.replace(/^\/api(\/v1)?\//, "").split("/");
  // emailed feedback and imports both create posts
  if (first === "inbound" || (first === "integrations" && second === "import")) return "posts";
  return LIVE_AREAS.find((area) => area === first) ?? null;
}

// only the area is sent, so each client refetches with its own permissions
export const announceChanges = createMiddleware(async (c, next) => {
  await next();
  if (READS.has(c.req.method) || !c.res.ok) return;
  const area = liveArea(c.req.path);
  if (area) server?.publish(TOPIC, JSON.stringify({ area }));
});

export function serveLive(fetch: (request: Request, env: object) => Response | Promise<Response>) {
  return (request: Request, current: Server<undefined>) => {
    if (!env.liveUpdates || new URL(request.url).pathname !== LIVE_PATH) {
      return fetch(request, current);
    }
    server = current;
    if (current.upgrade(request, { data: undefined })) return;
    return new Response("Expected a WebSocket", { status: 426 });
  };
}

export const liveSocket: WebSocketHandler<undefined> = {
  maxPayloadLength: 1024,
  open(socket) {
    socket.subscribe(TOPIC);
  },
  message() {},
};
