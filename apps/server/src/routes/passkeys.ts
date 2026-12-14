import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type AppEnv, rateLimit, requireDirectSession, requireUser } from "../middleware";
import {
  checkPasskey,
  listPasskeys,
  PASSKEY_LIMIT,
  passkeyCount,
  passkeyOrigin,
  registerPasskey,
  registrationOptions,
  removePasskey,
  sendPasskeyAddedEmail,
  signInOptions,
  twoFactorOptions,
} from "../passkeys";
import { startSession } from "../session";
import {
  challengeUserId,
  finishChallengeWith,
  identityCheckError,
  stepUpError,
} from "../two-factor";
import { vValidator } from "../validator";
import { oauthOnly, workspaceBranding } from "../workspace";

const encoded = (max: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(max));
const attachment = v.optional(v.picklist(["platform", "cross-platform"]));

const registration = v.object({
  id: encoded(1400),
  rawId: encoded(1400),
  type: v.literal("public-key"),
  authenticatorAttachment: attachment,
  response: v.object({
    clientDataJSON: encoded(8000),
    attestationObject: encoded(40000),
    transports: v.optional(v.pipe(v.array(v.pipe(v.string(), v.maxLength(20))), v.maxLength(10))),
  }),
});

const assertion = v.object({
  id: encoded(1400),
  rawId: encoded(1400),
  type: v.literal("public-key"),
  authenticatorAttachment: attachment,
  response: v.object({
    clientDataJSON: encoded(8000),
    authenticatorData: encoded(8000),
    signature: encoded(8000),
    userHandle: v.optional(v.pipe(v.string(), v.maxLength(400))),
  }),
});

const assertionBody = v.object({ response: assertion });
const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const CONNECTED_ONLY = "Sign in with a connected account.";
const NO_ADDRESS =
  "Passkeys aren't available on this site yet. Its owner needs to set PUBLIC_URL on the server.";

const requirePasskeyOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (!passkeyOrigin(c)) return c.json({ error: NO_ADDRESS }, 400);
  await next();
});
const PASSKEY_FAILED = "That passkey didn't work. Try again or sign in another way.";

export const passkeys = new Hono<AppEnv>()
  .post("/login/passkey/options", requirePasskeyOrigin, rateLimit(20, 60), async (c) => {
    if (await oauthOnly()) return c.json({ error: CONNECTED_ONLY }, 403);
    return c.json(await signInOptions(c));
  })

  .post(
    "/login/passkey",
    requirePasskeyOrigin,
    rateLimit(10, 60),
    vValidator("json", assertionBody),
    async (c) => {
      if (await oauthOnly()) return c.json({ error: CONNECTED_ONLY }, 403);
      const { response } = c.req.valid("json");
      const checked = await checkPasskey(c, "sign_in", { ...response, clientExtensionResults: {} });
      if (checked === null) return c.json({ error: PASSKEY_FAILED }, 401);
      if (!(await startSession(c, checked.userId, checked.passwordHash))) {
        return c.json({ error: PASSKEY_FAILED }, 401);
      }
      return c.json({ ok: true as const });
    },
  )

  .post("/login/two-factor/passkey/options", requirePasskeyOrigin, rateLimit(20, 60), async (c) => {
    const userId = await challengeUserId(c);
    if (userId === null) {
      return c.json({ error: "Your sign-in expired. Enter your password again." }, 410);
    }
    const options = await twoFactorOptions(c, userId);
    if (!options) return c.json({ error: "This account has no passkeys. Enter a code." }, 400);
    return c.json(options);
  })

  .post(
    "/login/two-factor/passkey",
    requirePasskeyOrigin,
    rateLimit(10, 60),
    vValidator("json", assertionBody),
    async (c) => {
      const response = { ...c.req.valid("json").response, clientExtensionResults: {} };
      const outcome = await finishChallengeWith(
        c,
        async (userId) => (await checkPasskey(c, "two_factor", response, userId)) !== null,
      );
      if (outcome === "expired") {
        return c.json({ error: "Your sign-in expired. Enter your password again." }, 410);
      }
      if (outcome === "invalid") return c.json({ error: PASSKEY_FAILED }, 401);
      return c.json({ ok: true as const });
    },
  )

  .get("/passkeys", requireUser, requireDirectSession, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ passkeys: await listPasskeys(user.id) });
  })

  .post(
    "/passkeys/options",
    requireUser,
    requireDirectSession,
    requirePasskeyOrigin,
    rateLimit(10, 60),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if ((await passkeyCount(user.id)) >= PASSKEY_LIMIT) {
        return c.json(
          { error: `You can save up to ${PASSKEY_LIMIT} passkeys. Remove one to add another.` },
          400,
        );
      }
      const unchecked = await identityCheckError(c);
      if (unchecked) return unchecked;
      const siteName = (await workspaceBranding()).name || "UserCue";
      return c.json(await registrationOptions(c, user, siteName));
    },
  )

  .post(
    "/passkeys",
    requireUser,
    requireDirectSession,
    requirePasskeyOrigin,
    rateLimit(10, 60),
    vValidator(
      "json",
      v.object({
        name: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(60)), ""),
        response: registration,
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const unchecked = await identityCheckError(c);
      if (unchecked) return unchecked;
      const { name, response } = c.req.valid("json");
      if ((await passkeyCount(user.id)) >= PASSKEY_LIMIT) {
        return c.json(
          { error: `You can save up to ${PASSKEY_LIMIT} passkeys. Remove one to add another.` },
          400,
        );
      }
      const label = name || "Passkey";
      const outcome = await registerPasskey(c, user.id, label, {
        ...response,
        clientExtensionResults: {},
      });
      if (outcome === "full") {
        return c.json(
          { error: `You can save up to ${PASSKEY_LIMIT} passkeys. Remove one to add another.` },
          400,
        );
      }
      if (outcome === "duplicate") {
        return c.json({ error: "That passkey is already saved on an account." }, 409);
      }
      if (outcome === "invalid") {
        return c.json({ error: "The passkey couldn't be saved. Try adding it again." }, 400);
      }
      await recordAudit(c, "user.passkey", `${user.name} added a passkey named ${label}`);
      void sendPasskeyAddedEmail(c, user.email, label)
        .then((result) => {
          if (result.error) {
            console.error("Could not send the passkey email:", result.error);
          }
        })
        .catch((error: unknown) => console.error("Could not send the passkey email:", error));
      return c.json({ passkeys: await listPasskeys(user.id) });
    },
  )

  .delete(
    "/passkeys/:id",
    requireUser,
    requireDirectSession,
    vValidator("param", idParam),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const stale = await stepUpError(c);
      if (stale) return stale;
      const removed = await removePasskey(user.id, c.req.valid("param").id);
      if (removed === null) return c.json({ error: "That passkey no longer exists." }, 404);
      await recordAudit(c, "user.passkey", `${user.name} removed a passkey named ${removed}`);
      return c.json({ passkeys: await listPasskeys(user.id) });
    },
  );
