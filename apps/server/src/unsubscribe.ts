import { signPayload, verifyPayload } from "./secret";

export type EmailKind = "updates" | "digest";

export const EMAIL_KIND_LABELS: Record<EmailKind, string> = {
  updates: "email updates",
  digest: "the weekly digest",
};

const PREFIX = "unsub";

export function unsubscribeToken(userId: number, kind: EmailKind): string {
  return signPayload(`${PREFIX}:${userId}:${kind}`);
}

export function parseUnsubscribeToken(token: string): { userId: number; kind: EmailKind } | null {
  const payload = verifyPayload(token);
  if (!payload) return null;
  const [prefix, id, kind] = payload.split(":");
  const userId = Number(id);
  if (prefix !== PREFIX || !Number.isInteger(userId) || userId < 1) return null;
  if (kind !== "updates" && kind !== "digest") return null;
  return { userId, kind };
}

export function unsubscribePageUrl(origin: string, userId: number, kind: EmailKind): string {
  return `${origin}/unsubscribe/${unsubscribeToken(userId, kind)}`;
}

export function unsubscribeApiUrl(origin: string, userId: number, kind: EmailKind): string {
  return `${origin}/api/unsubscribe/${unsubscribeToken(userId, kind)}`;
}

export interface UnsubscribeLinks {
  pageUrl: string;
  apiUrl: string;
  kind: EmailKind;
}

export function unsubscribeLinks(origin: string, userId: number, kind: EmailKind) {
  return {
    pageUrl: unsubscribePageUrl(origin, userId, kind),
    apiUrl: unsubscribeApiUrl(origin, userId, kind),
    kind,
  } satisfies UnsubscribeLinks;
}
