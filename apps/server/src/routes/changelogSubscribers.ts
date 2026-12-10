import { CHANGELOG_SECTIONS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import {
  hasSubscription,
  parseSubscriberToken,
  removeSubscription,
  subscribe,
  subscriptionKinds,
  unsubscribeEmail,
} from "../changelogSubscribers";
import { emailEnabled } from "../mail";
import { type AppEnv, rateLimit } from "../middleware";
import { vValidator } from "../validator";
import { changelogFlags } from "../workspace";

const choice = v.object({
  kinds: v.pipe(v.array(v.picklist(CHANGELOG_SECTIONS)), v.minLength(1, "Pick at least one type.")),
});

const SIGN_IN = "Sign in to get updates by email.";
const INVALID = "This subscription link is no longer valid. Subscribe again from the changelog.";

export const changelogSubscribers = new Hono<AppEnv>()
  .get("/me", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: SIGN_IN }, 401);
    const kinds = user.email ? await subscriptionKinds(user.email) : null;
    return c.json({ email: user.email || null, kinds });
  })

  .post("/me", rateLimit(20, 60), vValidator("json", choice), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: SIGN_IN }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!(await changelogFlags()).enabled || !(await emailEnabled())) {
      return c.json({ error: "Email subscriptions aren't available here." }, 400);
    }
    if (!user.email) return c.json({ error: "Your account has no email address." }, 400);
    await subscribe(user.email, c.req.valid("json").kinds);
    return c.json({ ok: true });
  })

  .post("/me/unsubscribe", rateLimit(20, 60), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: SIGN_IN }, 401);
    if (user.email) await unsubscribeEmail(user.email);
    return c.json({ ok: true });
  })

  .get("/:token", rateLimit(30, 60), async (c) => {
    const id = parseSubscriberToken(c.req.param("token"));
    if (id === null || !(await hasSubscription(id))) return c.json({ error: INVALID }, 404);
    return c.json({ ok: true });
  })

  .post("/:token/unsubscribe", rateLimit(30, 60), async (c) => {
    const id = parseSubscriberToken(c.req.param("token"));
    if (id === null || !(await hasSubscription(id))) return c.json({ error: INVALID }, 404);
    await removeSubscription(id);
    return c.json({ ok: true });
  });
