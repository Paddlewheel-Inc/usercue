import { vValidator } from "@hono/valibot-validator";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { appSignInSettings, holdPendingLink, linkSignedInAccount, readTicket } from "../appLink";
import {
  newSigningSecret,
  revealSigningSecret,
  type SignInOutcome,
  signInFromApp,
  storeSigningSecret,
  updateAppSignIn,
} from "../appSignIn";
import { MAX_TOKEN_LENGTH, safeNext } from "../appToken";
import { recordAudit } from "../audit";
import { type AppEnv, identify, rateLimit, requirePermission } from "../middleware";
import { publicOrigin } from "../oauth";
import { stepUpError } from "../two-factor";

async function settingsPayload(c: Context<AppEnv>) {
  const settings = await appSignInSettings();
  const origin = publicOrigin(c);
  return {
    enabled: settings.enabled === 1,
    trustEmails: settings.trust_emails === 1,
    hasSecret: Boolean(settings.secret_cipher),
    secretHash: settings.secret_hash ? settings.secret_hash.slice(0, 12) : null,
    updatedAt: settings.updated_at,
    origin,
    signInUrl: `${origin}/sso`,
  };
}

function browserOnly(c: Context<AppEnv>) {
  if (c.get("apiKeyId") === null) return null;
  return c.json({ error: "Sign in to manage the signing secret." }, 403);
}

export const appSignInSettingsRoutes = new Hono<AppEnv>()
  .get("/", requirePermission("manage_settings"), async (c) => c.json(await settingsPayload(c)))

  .put(
    "/",
    requirePermission("manage_settings"),
    vValidator("json", v.object({ enabled: v.boolean(), trustEmails: v.boolean() })),
    async (c) => {
      const body = c.req.valid("json");
      const current = await appSignInSettings();
      if (body.enabled && !current.secret_cipher) {
        return c.json({ error: "Make a signing secret first." }, 400);
      }
      if (body.trustEmails && current.trust_emails !== 1) {
        const stale = await stepUpError(c);
        if (stale) return stale;
      }
      await updateAppSignIn(body.enabled, body.trustEmails);
      const changes: string[] = [];
      if (body.enabled !== (current.enabled === 1)) {
        changes.push(
          body.enabled ? "turned on sign in from your app" : "turned off sign in from your app",
        );
      }
      if (body.trustEmails !== (current.trust_emails === 1)) {
        changes.push(
          body.trustEmails
            ? "started trusting app email addresses"
            : "stopped trusting app email addresses",
        );
      }
      if (changes.length) {
        await recordAudit(c, "settings.app_sign_in", `Changed app sign-in: ${changes.join(", ")}`);
      }
      return c.json(await settingsPayload(c));
    },
  )

  .post("/secret", requirePermission("manage_settings"), rateLimit(10, 60), async (c) => {
    const blocked = browserOnly(c);
    if (blocked) return blocked;
    const stale = await stepUpError(c);
    if (stale) return stale;
    const existed = (await appSignInSettings()).secret_cipher !== "";
    const secret = newSigningSecret();
    await storeSigningSecret(secret);
    await recordAudit(
      c,
      "settings.app_sign_in",
      existed ? "Replaced the app sign-in signing secret" : "Made an app sign-in signing secret",
    );
    c.header("Cache-Control", "no-store");
    return c.json({ secret, settings: await settingsPayload(c) });
  })

  .post("/secret/reveal", requirePermission("manage_settings"), rateLimit(10, 60), async (c) => {
    const blocked = browserOnly(c);
    if (blocked) return blocked;
    const stale = await stepUpError(c);
    if (stale) return stale;
    const secret = await revealSigningSecret();
    if (!secret) return c.json({ error: "There is no signing secret yet." }, 404);
    await recordAudit(c, "settings.app_sign_in", "Revealed the app sign-in signing secret");
    c.header("Cache-Control", "no-store");
    return c.json({ secret });
  });

function linkUrl(ticket: string, next: string) {
  const params = new URLSearchParams({ ticket });
  if (next !== "/") params.set("next", next);
  return `/sso/link?${params}`;
}

export const appAuth = new Hono<AppEnv>().post(
  "/sso",
  rateLimit(20, 60),
  vValidator(
    "json",
    v.object({
      token: v.pipe(v.string(), v.maxLength(MAX_TOKEN_LENGTH)),
      mode: v.optional(v.picklist(["cookie", "embed"]), "cookie"),
      next: v.optional(v.pipe(v.string(), v.maxLength(500))),
    }),
  ),
  async (c) => {
    const body = c.req.valid("json");
    const next = safeNext(body.next);
    if (!next) return c.json({ error: "Choose a page on this site to go to.", code: "next" }, 400);
    c.header("Cache-Control", "no-store");
    const outcome = await signInFromApp(c, body.token, body.mode);
    if (outcome.kind === "error") {
      return c.json({ error: outcome.message, code: outcome.code }, outcome.status);
    }
    if (outcome.kind === "sign_in_first") {
      if (body.mode === "cookie") holdPendingLink(c, outcome.ticket);
      return c.json(
        {
          error: outcome.message,
          code: "sign_in_first" as const,
          linkUrl: linkUrl(outcome.ticket, next),
        },
        409,
      );
    }
    if (outcome.kind === "challenge") {
      return c.json({ ok: false as const, twoFactor: true as const });
    }
    return c.json({
      ok: true as const,
      twoFactor: false as const,
      created: outcome.kind === "session" && outcome.created,
      embedSession: outcome.kind === "session" ? outcome.embedSession : null,
      next,
    });
  },
);

function failPage(c: Context<AppEnv>, message: string, dest = "/login") {
  c.header("Cache-Control", "no-store");
  return c.redirect(`${dest}?error=${encodeURIComponent(message)}`);
}

function respond(c: Context<AppEnv>, outcome: SignInOutcome, next: string) {
  c.header("Cache-Control", "no-store");
  if (outcome.kind === "error") return failPage(c, outcome.message);
  if (outcome.kind === "sign_in_first") {
    holdPendingLink(c, outcome.ticket);
    return failPage(c, outcome.message);
  }
  if (outcome.kind === "challenge") return c.redirect("/login?twoFactor=1");
  return c.redirect(next);
}

export const ssoPages = new Hono<AppEnv>()
  .use(identify)
  .get("/", rateLimit(20, 60), async (c) => {
    const next = safeNext(c.req.query("next"));
    if (!next) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "Choose a page on this site to go to.", code: "next" }, 400);
    }
    const token = c.req.query("token");
    if (!token) return failPage(c, "This sign-in link is missing its token.");
    return respond(c, await signInFromApp(c, token, "cookie"), next);
  })
  .get("/link", rateLimit(20, 60), async (c) => {
    const next = safeNext(c.req.query("next")) ?? "/";
    const pending = readTicket(c.req.query("ticket"));
    if (!pending) return failPage(c, "This link has expired. Go back to your app and try again.");
    const user = c.get("user");
    if (!user) {
      holdPendingLink(c, c.req.query("ticket") ?? "");
      return failPage(
        c,
        "Sign in to your existing account. It will be linked to your app straight away.",
      );
    }
    const result = await linkSignedInAccount(pending, user.id, "while signed in");
    if (result === "linked") {
      c.header("Cache-Control", "no-store");
      return c.redirect(next);
    }
    const message =
      result === "mismatch"
        ? "You're signed in to a different account. Sign out, then sign in with the email your app uses."
        : result === "taken"
          ? "This person is already linked to another account."
          : result === "suspended"
            ? "Your account has been suspended."
            : "Signing in from your app is turned off for this workspace.";
    return failPage(c, message, "/account");
  });
