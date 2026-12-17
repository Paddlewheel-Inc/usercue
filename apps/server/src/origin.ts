import { db } from "./db";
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

export function siteOrigin(): string {
  try {
    const url = new URL(env.siteUrl.trim());
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.origin;
    }
  } catch {}
  return "";
}

const readSeenOrigin = db.query<{ seen_origin: string }>(
  "SELECT seen_origin FROM workspace WHERE id = 1",
);
const saveSeenOrigin = db.query("UPDATE workspace SET seen_origin = ? WHERE id = 1");

let seenOrigin = "";

export async function loadSeenOrigin(): Promise<void> {
  seenOrigin = (await readSeenOrigin.get())?.seen_origin ?? "";
}

export function noteStaffOrigin(requested: string): void {
  if (!env.production || jobOrigin() || requested === seenOrigin) return;
  seenOrigin = requested;
  void saveSeenOrigin.run(requested).catch((error) => console.error(error));
}

export function trustedRequestOrigin(requested: string, staff: boolean): string {
  if (!env.production || staff) return requested;
  return seenOrigin || requested;
}
