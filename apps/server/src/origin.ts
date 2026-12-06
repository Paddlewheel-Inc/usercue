import { env } from "./env";

export function emailOrigin(requestOrigin = ""): string | null {
  return jobOrigin() || (env.production ? null : requestOrigin.replace(/\/$/, "") || null);
}

export function jobOrigin(): string {
  try {
    const url = new URL(env.publicUrl);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.origin;
    }
  } catch {}
  return "";
}
