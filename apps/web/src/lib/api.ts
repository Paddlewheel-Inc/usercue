import type { AppType } from "@usercue/server";
import type { ApiKeyExpiry, Permission } from "@usercue/shared";
import type { InferRequestType, InferResponseType } from "hono/client";
import { hc } from "hono/client";
import { visitorHeaders } from "./visitor";

export const api = hc<AppType>("/", { headers: visitorHeaders }).api;

export function probeHostedAvailability(signal: AbortSignal) {
  return fetch("/_usercue/ready", {
    method: "HEAD",
    cache: "no-store",
    credentials: "omit",
    redirect: "manual",
    signal,
  });
}

export type Post = InferResponseType<typeof api.posts.$get, 200>[number];
export type PostDetail = InferResponseType<(typeof api.posts)[":id"]["$get"], 200>;
export type Webhook = InferResponseType<typeof api.integrations.webhooks.$get, 200>[number];
export type Comment = PostDetail["comments"][number];
export type ChangelogList = InferResponseType<typeof api.changelog.$get, 200>;
export type ChangelogEntry = ChangelogList["entries"][number];
export type ChangelogDetail = InferResponseType<(typeof api.changelog)[":id"]["$get"], 200>;
export type ChangelogComment = ChangelogDetail["comments"][number];
export type Task = InferResponseType<typeof api.tasks.$get, 200>[number];
export type TaskDetail = InferResponseType<(typeof api.tasks)[":id"]["$get"], 200>;
export type TaskActivity = TaskDetail["activity"][number];
export type Board = InferResponseType<typeof api.boards.$get, 200>[number];
type BoardFormRoute = (typeof api.boards)[":slug"]["form"];
export type BoardForm = InferResponseType<BoardFormRoute["$get"], 200>;
export type BoardFormInput = InferRequestType<BoardFormRoute["$put"]>["json"];
export type StaffPage = InferResponseType<(typeof api)["staff-page"]["$get"], 200>;
export type StaffProfile = StaffPage["entries"][number];
export type StaffPageManage = InferResponseType<(typeof api)["staff-page"]["manage"]["$get"], 200>;
export type AuthProvider = InferResponseType<typeof api.auth.providers.$get, 200>[number];
type ApiKeysRoute = (typeof api.settings)["api-keys"];
export type ApiKey = InferResponseType<ApiKeysRoute["$get"], 200>[number];

export const MAINTENANCE_CODE = "maintenance";

export function isMaintenanceError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.code === MAINTENANCE_CODE;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly method?: string,
  ) {
    super(message);
  }
}

export function isGone(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

export const apiKeys = {
  list: () => unwrap(api.settings["api-keys"].$get()),
  create: (body: {
    name: string;
    permissions: Permission[];
    expiry: ApiKeyExpiry;
    allowedIps: string[];
  }) => unwrap(api.settings["api-keys"].$post({ json: body })),
  update: (
    id: number,
    json: { permissions?: Permission[]; expiry?: ApiKeyExpiry; allowedIps?: string[] },
  ) =>
    unwrap(
      api.settings["api-keys"][":id"].$patch({
        param: { id: String(id) },
        json,
      }),
    ),
  regenerate: (id: number) =>
    unwrap(api.settings["api-keys"][":id"].regenerate.$post({ param: { id: String(id) } })),
  revoke: (id: number) =>
    unwrap(api.settings["api-keys"][":id"].$delete({ param: { id: String(id) } })),
};

type JsonResponse = { ok: boolean; status: number; json(): Promise<unknown> };
type ResponseBody = {
  error?: string;
  code?: string;
  method?: string;
  url?: string;
  maintenance?: boolean;
} | null;

function statusMessage(status: number) {
  if (status === 413) return "That file is larger than this server accepts. Try a smaller one.";
  if (status === 429) return "Too many requests. Wait a minute, then try again.";
  if (status >= 502 && status <= 504) {
    return "The server isn't responding right now. Try again in a moment.";
  }
  return `Something went wrong on the server (error ${status}). Try again in a moment.`;
}

async function jsonOrNull(res: JsonResponse) {
  return (await res.json().catch(() => null)) as ResponseBody;
}
type Success<R extends JsonResponse> = Awaited<ReturnType<Exclude<R, { ok: false }>["json"]>>;

export async function uploadFile(file: File): Promise<string> {
  const data = new FormData();
  data.append("file", file);
  const res = await fetch("/api/uploads", { method: "POST", body: data });
  const body = await jsonOrNull(res);
  if (!res.ok) throw new ApiError(body?.error ?? statusMessage(res.status), res.status);
  if (!body?.url) throw new ApiError("Could not upload file", res.status);
  return body.url;
}

export async function restoreBackup(file: File, replace: boolean) {
  const res = await fetch(`/api/backup/restore?replace=${replace}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": file.type || "application/octet-stream" },
  });
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    code?: string;
    method?: string;
    rows?: Record<string, number>;
    uploads?: number;
  } | null;
  if (!res.ok || !body?.ok) {
    throw new ApiError(
      body?.error ?? "Could not restore the backup",
      res.status,
      body?.code,
      body?.method,
    );
  }
  return { rows: body.rows ?? {}, uploads: body.uploads ?? 0 };
}

export const UPLOAD_FAILED =
  "The upload failed. Check the file is an image under the size limit, then try again.";

export function uploadImage(file: File): Promise<string> {
  return uploadFile(file);
}

export async function unwrap<R extends JsonResponse>(response: Promise<R>): Promise<Success<R>> {
  const res = await response;
  if (!res.ok) {
    const detail = await jsonOrNull(res);
    throw new ApiError(
      detail?.error ?? statusMessage(res.status),
      res.status,
      detail?.code ?? (detail?.maintenance === true ? MAINTENANCE_CODE : undefined),
      detail?.method,
    );
  }
  return (await res.json()) as Success<R>;
}
