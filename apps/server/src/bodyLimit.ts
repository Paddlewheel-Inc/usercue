import type { Server } from "bun";

export class BodyTooLarge extends Error {
  constructor() {
    super("The request is too large.");
  }
}

export const LARGE_BODY_PATHS = new Set(["/api/backup/restore", "/api/v1/backup/restore"]);

export function bodyLimitFor(request: Request, limits: { normal: number; large: number }) {
  if (request.method !== "POST") return limits.normal;
  return LARGE_BODY_PATHS.has(new URL(request.url).pathname) ? limits.large : limits.normal;
}

function tooLarge() {
  return Response.json({ error: "The request is too large." }, { status: 413 });
}

function capped(body: ReadableStream<Uint8Array>, max: number) {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > max) controller.error(new BodyTooLarge());
        else controller.enqueue(chunk);
      },
    }),
  );
}

export function limitBodies<S extends Server<D>, D, R>(
  fetch: (request: Request, server: S) => R,
  limits: { normal: number; large: number },
) {
  return (request: Request, server: S): R | Response => {
    const max = bodyLimitFor(request, limits);
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^\d+$/.test(length.trim()) || Number(length) > max) return tooLarge();
      return fetch(request, server);
    }
    if (!request.body) return fetch(request, server);
    const limited = new Request(request, { body: capped(request.body, max) });
    const view = new Proxy(server, {
      get(target, key) {
        if (key === "requestIP") return () => target.requestIP(request);
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return fetch(limited, view);
  };
}
