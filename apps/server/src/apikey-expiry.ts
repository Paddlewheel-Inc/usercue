import { API_KEY_EXPIRY_SECONDS, type ApiKeyExpiry } from "@usercue/shared";

export function expiryFrom(
  option: ApiKeyExpiry,
  now = Math.floor(Date.now() / 1000),
): number | null {
  return option === "never" ? null : now + API_KEY_EXPIRY_SECONDS[option];
}

export function isExpired(expiresAt: number | null, now = Math.floor(Date.now() / 1000)): boolean {
  return expiresAt !== null && expiresAt <= now;
}
