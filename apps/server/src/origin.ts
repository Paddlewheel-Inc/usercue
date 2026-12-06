import { env } from "./env";

export function emailOrigin(requestOrigin = ""): string | null {
  return jobOrigin() || (env.production ? null : requestOrigin.replace(/\/$/, "") || null);
}

export function jobOrigin(): string {
  try {
    const domain = env.publicDomain.trim();
    if (!env.publicUrl && !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(domain)) return "";
    const url = new URL(env.publicUrl || `https://${domain}`);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.origin;
    }
  } catch {}
  return "";
}
