import {
  CAPTCHA_ACTIONS,
  CAPTCHA_PROVIDERS,
  type CaptchaAction,
  type CaptchaProvider,
} from "@usercue/shared";
import type { Context } from "hono";
import { env } from "./env";
import type { AppEnv } from "./middleware";
import { getWorkspace } from "./workspace";

const VERIFY_URLS: Record<CaptchaProvider, string> = {
  recaptcha: "https://www.google.com/recaptcha/api/siteverify",
  hcaptcha: "https://api.hcaptcha.com/siteverify",
};
const TIMEOUT_MS = 8_000;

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
}

function forced(action: CaptchaAction): boolean {
  return env.captchaActions.includes("all") || env.captchaActions.includes(action);
}

function keysFor(provider: CaptchaProvider): { siteKey: string; secretKey: string } {
  return provider === "hcaptcha"
    ? { siteKey: env.hcaptchaSiteKey, secretKey: env.hcaptchaSecretKey }
    : { siteKey: env.recaptchaSiteKey, secretKey: env.recaptchaSecretKey };
}

function availableProviders(): Record<CaptchaProvider, boolean> {
  const has = (provider: CaptchaProvider) => {
    const keys = keysFor(provider);
    return Boolean(keys.siteKey && keys.secretKey);
  };
  return { recaptcha: has("recaptcha"), hcaptcha: has("hcaptcha") };
}

export function activeProvider(): CaptchaProvider | null {
  const available = availableProviders();
  const wanted = CAPTCHA_PROVIDERS.find((provider) => provider === env.captchaProvider);
  if (wanted) return available[wanted] ? wanted : null;
  return CAPTCHA_PROVIDERS.find((provider) => available[provider]) ?? null;
}

export async function captchaSettings(): Promise<CaptchaSettings> {
  const workspace = await getWorkspace();
  const provider = activeProvider();
  const configured = provider !== null;
  const enabled = (action: CaptchaAction, column: number) =>
    configured && (column === 1 || forced(action));
  return {
    provider,
    siteKey: provider ? keysFor(provider).siteKey : "",
    configured,
    available: availableProviders(),
    actions: {
      posts: enabled("posts", workspace.captcha_posts),
      comments: enabled("comments", workspace.captcha_comments),
      login: enabled("login", workspace.captcha_login),
      setup: enabled("setup", workspace.captcha_setup),
    },
    fromEnv: Object.fromEntries(
      CAPTCHA_ACTIONS.map((action) => [action, forced(action)]),
    ) as Record<CaptchaAction, boolean>,
  };
}

interface VerifyOptions {
  provider?: CaptchaProvider;
  secret: string;
  siteKey?: string;
  token: unknown;
  remoteIp?: string;
  fetcher?: typeof fetch;
}

export async function verifyCaptcha({
  provider = "recaptcha",
  secret,
  siteKey,
  token,
  remoteIp,
  fetcher = fetch,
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
  const keys = keysFor(settings.provider);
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
