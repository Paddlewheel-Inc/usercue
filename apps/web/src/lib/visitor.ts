const STORAGE_KEY = "usercue:visitor";
const SESSION_KEY = "usercue:embed-session";
const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const SESSION_PATTERN = /^[A-Za-z0-9_-]{40,64}$/;

export const isEmbedded = () => window.location.pathname.startsWith("/embed");

function createId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function visitorId(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && ID_PATTERN.test(stored)) return stored;
    const created = createId();
    localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return createId();
  }
}

export interface EmbedSession {
  jti: string;
  token: string;
}

export function readEmbedSession(): EmbedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EmbedSession>;
    if (typeof parsed.jti !== "string" || typeof parsed.token !== "string") return null;
    return SESSION_PATTERN.test(parsed.token) ? { jti: parsed.jti, token: parsed.token } : null;
  } catch {
    return null;
  }
}

export function saveEmbedSession(session: EmbedSession | null) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}

export const EMBED_SESSION_KEY = SESSION_KEY;

export function visitorHeaders(): Record<string, string> {
  if (!isEmbedded()) return {};
  const session = readEmbedSession();
  return session
    ? { "x-visitor-id": visitorId(), "x-embed-session": session.token }
    : { "x-visitor-id": visitorId() };
}
