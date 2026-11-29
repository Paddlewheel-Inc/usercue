import { CAPTCHA_ACTIONS, type CaptchaAction } from "@usercue/shared";
import type { Context } from "hono";
import { env } from "./env";
import type { AppEnv } from "./middleware";
import { getWorkspace } from "./workspace";

const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const HCAPTCHA_VERIFY_URL = "https://api.hcaptcha.com/siteverify";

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
  siteKey: string;
  configured: boolean;
  captchaType: string;
  actions: Record<CaptchaAction, boolean>;
  fromEnv: Record<CaptchaAction, boolean>;
}

function forced(action: CaptchaAction): boolean {
  return env.captchaActions.includes("all") || env.captchaActions.includes(action);
}

export async function captchaSettings(): Promise<CaptchaSettings> {
  const workspace = await getWorkspace();
  const configured = Boolean(env.captchaSiteKey && env.captchaSecretKey);
  const enabled = (action: CaptchaAction, column: number) =>
    configured && (column === 1 || forced(action));
  const captchaType = env.captchaType.toLowerCase();
  return {
    siteKey: env.captchaSiteKey,
    configured,
    captchaType,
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
  secret: string;
  token: unknown;
  remoteIp?: string;
  fetcher?: typeof fetch;
}


export async function verifyCaptcha({
  secret,
  token,
  remoteIp,
  fetcher = fetch,
}: VerifyOptions): Promise<void> {
  if (typeof token !== "string" || !token.trim()) {
    throw new CaptchaError("Complete the captcha to continue.");
  }

  if (!secret) {
    throw new CaptchaError("Captcha is not configured on this instance.", 503);
  }

  const captchaType = env.captchaType.toLowerCase();

  const verifyUrls: Record<string, string> = {
    recaptcha: RECAPTCHA_VERIFY_URL,
    hcaptcha: HCAPTCHA_VERIFY_URL,
    turnstile: TURNSTILE_VERIFY_URL,
  };

  const verifyUrl = verifyUrls[captchaType];

  if (!verifyUrl) {
    throw new CaptchaError("Invalid captcha provider configuration.", 503);
  }

  const body = new URLSearchParams({
    secret,
    response: token,
  });

  if (remoteIp) {
    body.set("remoteip", remoteIp);
  }

  let response: Response;

  try {
    response = await fetcher(verifyUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CaptchaError("Could not verify the captcha. Try again.", 503);
  }

  if (!response.ok) {
    throw new CaptchaError("Could not verify the captcha. Try again.", 503);
  }

  const result = (await response.json().catch(() => null)) as {
    success?: boolean;
  } | null;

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
  if (!settings.actions[action]) return;
  await verifyCaptcha({ secret: env.captchaSecretKey, token, remoteIp: clientIp(c) });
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
