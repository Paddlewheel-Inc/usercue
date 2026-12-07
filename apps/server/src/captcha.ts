import {
  CAPTCHA_ACTIONS,
  CAPTCHA_PROVIDERS,
  type CaptchaAction,
  type CaptchaKeyedProvider,
  type CaptchaProvider,
} from "@usercue/shared";
import { CappedMap, createChallenge, randomInt, verifySolution } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import type { Payload } from "altcha-lib/types";
import type { Context } from "hono";
import { env } from "./env";
import type { AppEnv } from "./middleware";
import { decryptSecret, deriveSecret } from "./secret";
import { fetchIntegration } from "./transport";
import { getWorkspace, type WorkspaceRow } from "./workspace";

const VERIFY_URLS: Record<CaptchaKeyedProvider, string> = {
  recaptcha: "https://www.google.com/recaptcha/api/siteverify",
  hcaptcha: "https://api.hcaptcha.com/siteverify",
};
const TIMEOUT_MS = 8_000;
const ALTCHA_ALGORITHM = "PBKDF2/SHA-256";
const ALTCHA_COST = 5_000;
const ALTCHA_COUNTER_RANGE = [1_000, 3_000] as const;
const ALTCHA_TTL_SECONDS = 300;
const ALTCHA_MAX_PAYLOAD = 8_000;
const altchaUsed = new CappedMap({ maxSize: 20_000 });

export class CaptchaError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 503 = 400,
  ) {
    super(message);
  }
}

export interface CaptchaSettings {
  provider: CaptchaProvider | null;
  siteKey: string;
  configured: boolean;
  available: Record<CaptchaProvider, boolean>;
  actions: Record<CaptchaAction, boolean>;
  fromEnv: Record<CaptchaAction, boolean>;
  providerFromEnv: boolean;
  choice: CaptchaProvider | null;
}

export type KeySource = "workspace" | "env" | "builtin" | null;

interface Keys {
  siteKey: string;
  secretKey: string;
  source: KeySource;
}

function forced(action: CaptchaAction): boolean {
  return env.captchaActions.includes("all") || env.captchaActions.includes(action);
}

function open(cipher: string): string {
  try {
    return decryptSecret(cipher);
  } catch {
    return "";
  }
}

function keysFor(provider: CaptchaProvider, workspace: WorkspaceRow): Keys {
  if (provider === "altcha") return { siteKey: "", secretKey: "", source: "builtin" };
  const saved =
    provider === "hcaptcha"
      ? { siteKey: workspace.hcaptcha_site_key, cipher: workspace.hcaptcha_secret_cipher }
      : { siteKey: workspace.recaptcha_site_key, cipher: workspace.recaptcha_secret_cipher };
  if (saved.siteKey && saved.cipher) {
    const secretKey = open(saved.cipher);
    if (secretKey) return { siteKey: saved.siteKey, secretKey, source: "workspace" };
  }
  const fromEnv =
    provider === "hcaptcha"
      ? { siteKey: env.hcaptchaSiteKey, secretKey: env.hcaptchaSecretKey }
      : { siteKey: env.recaptchaSiteKey, secretKey: env.recaptchaSecretKey };
  if (fromEnv.siteKey && fromEnv.secretKey) return { ...fromEnv, source: "env" };
  return { siteKey: "", secretKey: "", source: null };
}

function availableProviders(workspace: WorkspaceRow): Record<CaptchaProvider, boolean> {
  return {
    recaptcha: keysFor("recaptcha", workspace).source !== null,
    hcaptcha: keysFor("hcaptcha", workspace).source !== null,
    altcha: true,
  };
}

function envChoice(): CaptchaProvider | undefined {
  return CAPTCHA_PROVIDERS.find((provider) => provider === env.captchaProvider);
}

function savedChoice(workspace: WorkspaceRow): CaptchaProvider | null {
  return CAPTCHA_PROVIDERS.find((provider) => provider === workspace.captcha_provider) ?? null;
}

export function activeProvider(workspace: WorkspaceRow): CaptchaProvider | null {
  const available = availableProviders(workspace);
  const pinned = envChoice();
  if (pinned) return available[pinned] ? pinned : null;
  const chosen = savedChoice(workspace);
  if (chosen && available[chosen]) return chosen;
  return CAPTCHA_PROVIDERS.find((provider) => available[provider]) ?? null;
}

export async function captchaSettings(): Promise<CaptchaSettings> {
  const workspace = await getWorkspace();
  const provider = activeProvider(workspace);
  const configured = provider !== null;
  const enabled = (action: CaptchaAction, column: number) =>
    configured && (column === 1 || forced(action));
  return {
    provider,
    siteKey: provider ? keysFor(provider, workspace).siteKey : "",
    configured,
    available: availableProviders(workspace),
    actions: {
      posts: enabled("posts", workspace.captcha_posts),
      comments: enabled("comments", workspace.captcha_comments),
      login: enabled("login", workspace.captcha_login),
      setup: enabled("setup", workspace.captcha_setup),
    },
    fromEnv: Object.fromEntries(
      CAPTCHA_ACTIONS.map((action) => [action, forced(action)]),
    ) as Record<CaptchaAction, boolean>,
    providerFromEnv: envChoice() !== undefined,
    choice: savedChoice(workspace),
  };
}

export function captchaProviderDetails(workspace: WorkspaceRow) {
  const details = (provider: CaptchaKeyedProvider) => {
    const keys = keysFor(provider, workspace);
    const saved =
      provider === "hcaptcha"
        ? {
            siteKey: workspace.hcaptcha_site_key,
            hash: workspace.hcaptcha_secret_hash,
          }
        : {
            siteKey: workspace.recaptcha_site_key,
            hash: workspace.recaptcha_secret_hash,
          };
    return {
      source: keys.source,
      siteKey: saved.siteKey,
      secretHash: saved.hash ? saved.hash.slice(0, 12) : null,
    };
  };
  return {
    recaptcha: details("recaptcha"),
    hcaptcha: details("hcaptcha"),
    altcha: { source: "builtin" as KeySource, siteKey: "", secretHash: null as string | null },
  };
}

interface VerifyOptions {
  provider?: CaptchaKeyedProvider;
  secret: string;
  siteKey?: string;
  token: unknown;
  remoteIp?: string;
  fetcher?: typeof fetchIntegration;
}

export async function verifyCaptcha({
  provider = "recaptcha",
  secret,
  siteKey,
  token,
  remoteIp,
  fetcher = fetchIntegration,
}: VerifyOptions): Promise<void> {
  if (typeof token !== "string" || !token.trim()) {
    throw new CaptchaError("Complete the captcha to continue.");
  }
  if (!secret) throw new CaptchaError("Captcha is not configured on this instance.", 503);

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  if (provider === "hcaptcha" && siteKey) body.set("sitekey", siteKey);

  let response: Response;
  try {
    response = await fetcher(VERIFY_URLS[provider], {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CaptchaError("Could not verify the captcha. Try again.", 503);
  }
  if (!response.ok) {
    throw new CaptchaError("Could not verify the captcha. Try again.", 503);
  }
  const result = (await response.json().catch(() => null)) as { success?: boolean } | null;
  if (result?.success !== true) {
    throw new CaptchaError("Captcha check failed. Try again.");
  }
}

function altchaSecrets() {
  return {
    hmacSignatureSecret: deriveSecret("altcha-signature"),
    hmacKeySignatureSecret: deriveSecret("altcha-key"),
  };
}

export async function createAltchaChallenge() {
  return createChallenge({
    algorithm: ALTCHA_ALGORITHM,
    cost: ALTCHA_COST,
    counter: randomInt(ALTCHA_COUNTER_RANGE[0], ALTCHA_COUNTER_RANGE[1]),
    deriveKey,
    expiresAt: Math.floor(Date.now() / 1000) + ALTCHA_TTL_SECONDS,
    ...altchaSecrets(),
  });
}

function decodeAltchaPayload(token: string): Payload | null {
  try {
    const parsed = JSON.parse(Buffer.from(token, "base64").toString("utf8"));
    if (parsed?.challenge?.parameters && parsed.solution) return parsed as Payload;
    return null;
  } catch {
    return null;
  }
}

export async function verifyAltcha(token: unknown, used = altchaUsed): Promise<void> {
  if (typeof token !== "string" || !token.trim()) {
    throw new CaptchaError("Complete the captcha to continue.");
  }
  const payload = token.length <= ALTCHA_MAX_PAYLOAD ? decodeAltchaPayload(token) : null;
  if (!payload) throw new CaptchaError("Captcha check failed. Try again.");
  const result = await verifySolution({
    challenge: payload.challenge,
    solution: payload.solution,
    deriveKey,
    ...altchaSecrets(),
  }).catch(() => null);
  const verified = result?.verified === true;
  const id = String(payload.challenge.parameters.nonce ?? "");
  if (!verified || !id || !used.setIfAbsent(id, true)) {
    throw new CaptchaError("Captcha check failed. Try again.");
  }
}

function clientIp(c: Context<AppEnv>): string | undefined {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || c.req.header("cf-connecting-ip")?.trim() || undefined;
}

export async function enforceCaptcha(
  c: Context<AppEnv>,
  action: CaptchaAction,
  token: unknown,
): Promise<void> {
  if (c.get("apiKeyId")) return;
  const settings = await captchaSettings();
  if (!settings.actions[action] || !settings.provider) return;
  if (settings.provider === "altcha") return verifyAltcha(token);
  const keys = keysFor(settings.provider, await getWorkspace());
  await verifyCaptcha({
    provider: settings.provider,
    secret: keys.secretKey,
    siteKey: keys.siteKey,
    token,
    remoteIp: clientIp(c),
  });
}

export async function checkCaptcha(
  c: Context<AppEnv>,
  action: CaptchaAction,
  token: unknown,
): Promise<Response | null> {
  try {
    await enforceCaptcha(c, action, token);
    return null;
  } catch (error) {
    if (error instanceof CaptchaError) return c.json({ error: error.message }, error.status);
    throw error;
  }
}
