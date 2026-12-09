import { api } from "./api";
import { readEmbedSession, saveEmbedSession } from "./visitor";

const HASH = /^#sso=([A-Za-z0-9_.-]{0,4096})$/;

export interface EmbedSignInProblem {
  message: string;
  linkUrl: string | null;
}

let taken: string | null | undefined;

export function takeSsoToken(): string | null {
  if (taken !== undefined) return taken;
  if (typeof window === "undefined") return null;
  const match = HASH.exec(window.location.hash);
  taken = match ? (match[1] ?? "") : null;
  if (match) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return taken;
}

function tokenId(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const json = atob(part.replaceAll("-", "+").replaceAll("_", "/"));
    const payload = JSON.parse(json) as { jti?: unknown };
    return typeof payload.jti === "string" ? payload.jti : null;
  } catch {
    return null;
  }
}

async function redeem(token: string, jti: string): Promise<EmbedSignInProblem | null> {
  if (readEmbedSession()?.jti === jti) return null;
  const response = await api.auth.sso.$post({ json: { token, mode: "embed" } });
  const body = (await response.json().catch(() => ({}))) as {
    embedSession?: string | null;
    error?: string;
    linkUrl?: string;
  };
  if (response.ok && body.embedSession) {
    saveEmbedSession({ jti, token: body.embedSession });
    return null;
  }
  saveEmbedSession(null);
  return {
    message: body.error ?? "Could not sign you in.",
    linkUrl:
      typeof body.linkUrl === "string" && body.linkUrl.startsWith("/sso/link?")
        ? body.linkUrl
        : null,
  };
}

export async function embedSignIn(token: string): Promise<EmbedSignInProblem | null> {
  if (!token) {
    saveEmbedSession(null);
    return null;
  }
  const jti = tokenId(token);
  if (!jti) {
    saveEmbedSession(null);
    return { message: "This sign-in link isn't valid.", linkUrl: null };
  }
  try {
    if (navigator.locks) {
      return await navigator.locks.request("usercue-embed-sign-in", () => redeem(token, jti));
    }
    return await redeem(token, jti);
  } catch {
    return { message: "Could not sign you in.", linkUrl: null };
  }
}
