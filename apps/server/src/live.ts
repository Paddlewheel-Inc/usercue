import { LIVE_AREAS, LIVE_PATH, type LiveArea } from "@usercue/shared";
import type { Server, WebSocketHandler } from "bun";
import { createMiddleware } from "hono/factory";
import { parse } from "hono/utils/cookie";
import { env } from "./env";
import { sessionIsStaff } from "./middleware";
import { clientAddress, trustedProxies } from "./request-limit";
import { isPublicPost, postPathId } from "./visibility";

const PUBLIC_TOPIC = "live";
const STAFF_TOPIC = "live:staff";
const READS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_SOCKETS = 10_000;
const MAX_SOCKETS_PER_ADDRESS = 20;

export interface LiveData {
  staff: boolean;
  address: string;
}

let server: Server<LiveData> | null = null;
let openSockets = 0;
const perAddress = new Map<string, number>();

export function staffOnlyChange(path: string): boolean {
  const rest = path.replace(/^\/api(\/v1)?\//, "");
  return (
    rest.startsWith("tasks") || rest.startsWith("reports") || /^posts\/\d+\/notes(\/|$)/.test(rest)
  );
}

export function sameHostOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function liveArea(path: string): LiveArea | null {
  const [first, second] = path.replace(/^\/api(\/v1)?\//, "").split("/");
  // emailed feedback and imports both create posts
  if (first === "inbound" || (first === "integrations" && second === "import")) return "posts";
  return LIVE_AREAS.find((area) => area === first) ?? null;
}

// each change makes every open page refetch, so an area is announced at most once a
// second, with one more announcement after a burst so its last change is not missed
const BATCH_MS = 1000;

const cooling = new Map<string, { again: boolean }>();

function publish(area: LiveArea, staffOnly: boolean) {
  const key = `${staffOnly ? "staff" : "public"}:${area}`;
  const state = cooling.get(key);
  if (state) {
    state.again = true;
    return;
  }
  const message = JSON.stringify({ area });
  server?.publish(STAFF_TOPIC, message);
  if (!staffOnly) server?.publish(PUBLIC_TOPIC, message);
  const next = { again: false };
  cooling.set(key, next);
  setTimeout(() => {
    cooling.delete(key);
    if (next.again) publish(area, staffOnly);
  }, BATCH_MS);
}

const privateChanges = new WeakSet<Request>();

export function markPrivateChange(request: Request) {
  privateChanges.add(request);
}

// only the area is sent, so each client refetches with its own permissions
export const announceChanges = createMiddleware(async (c, next) => {
  if (READS.has(c.req.method)) return next();
  const postId = postPathId(c.req.path);
  const hidden = postId !== null && !(await isPublicPost(postId));
  await next();
  if (!c.res.ok) return;
  const area = liveArea(c.req.path);
  const restricted = hidden || privateChanges.has(c.req.raw);
  if (area) publish(area, restricted || staffOnlyChange(c.req.path));
});

export function serveLive(fetch: (request: Request, env: object) => Response | Promise<Response>) {
  return async (request: Request, current: Server<LiveData>) => {
    if (!env.liveUpdates || new URL(request.url).pathname !== LIVE_PATH) {
      return fetch(request, current);
    }
    server = current;
    if (!sameHostOrigin(request.headers.get("origin"), request.headers.get("host"))) {
      return new Response("Forbidden", { status: 403 });
    }
    const peer = current.requestIP(request)?.address ?? "";
    const address = clientAddress(
      peer,
      request.headers.get("x-forwarded-for") ?? "",
      trustedProxies,
    );
    if (openSockets >= MAX_SOCKETS || (perAddress.get(address) ?? 0) >= MAX_SOCKETS_PER_ADDRESS) {
      return new Response("Too many connections", { status: 429 });
    }
    const token = parse(request.headers.get("cookie") ?? "", "sid").sid ?? "";
    const staff = await sessionIsStaff(token);
    if (current.upgrade(request, { data: { staff, address } })) return;
    return new Response("Expected a WebSocket", { status: 426 });
  };
}

export const liveSocket: WebSocketHandler<LiveData> = {
  maxPayloadLength: 1024,
  open(socket) {
    openSockets++;
    perAddress.set(socket.data.address, (perAddress.get(socket.data.address) ?? 0) + 1);
    socket.subscribe(socket.data.staff ? STAFF_TOPIC : PUBLIC_TOPIC);
  },
  close(socket) {
    openSockets = Math.max(0, openSockets - 1);
    const left = (perAddress.get(socket.data.address) ?? 1) - 1;
    if (left > 0) perAddress.set(socket.data.address, left);
    else perAddress.delete(socket.data.address);
  },
  message() {},
};
