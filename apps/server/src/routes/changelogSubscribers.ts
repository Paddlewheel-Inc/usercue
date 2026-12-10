import { Hono } from "hono";
import * as v from "valibot";
import {
  confirmSubscription,
  parseSubscriberToken,
  readSubscription,
  removeSubscription,
  requestSubscription,
} from "../changelogSubscribers";
import { emailEnabled } from "../mail";
import { type AppEnv, rateLimit } from "../middleware";
import { publicOrigin } from "../oauth";
import { emailOrigin } from "../origin";
import { vValidator } from "../validator";
import { changelogFlags } from "../workspace";

const subscription = v.object({
  email: v.pipe(
    v.string(),
    v.trim(),
    v.toLowerCase(),
    v.maxLength(254),
    v.email("Enter a valid email address."),
  ),
});

const INVALID = "This subscription link is no longer valid. Subscribe again from the changelog.";

async function subscriberId(token: string) {
  const id = parseSubscriberToken(token);
  return id !== null && (await readSubscription(id)) ? id : null;
}

export const changelogSubscribers = new Hono<AppEnv>()
  .post("/", rateLimit(5, 3600), vValidator("json", subscription), async (c) => {
    const origin = emailOrigin(publicOrigin(c));
    if (!(await changelogFlags()).enabled || !(await emailEnabled()) || !origin) {
      return c.json({ error: "Email subscriptions aren't available here." }, 400);
    }
    if (!(await requestSubscription(c.req.valid("json").email, origin))) {
      return c.json({ error: "We couldn't send the email. Try again later." }, 502);
    }
    return c.json({ ok: true });
  })

  .get("/:token", rateLimit(30, 60), async (c) => {
    const id = parseSubscriberToken(c.req.param("token"));
    const current = id === null ? null : await readSubscription(id);
    if (!current) return c.json({ error: INVALID }, 404);
    return c.json(current);
  })

  .post("/:token/confirm", rateLimit(30, 60), async (c) => {
    const id = await subscriberId(c.req.param("token"));
    if (id === null) return c.json({ error: INVALID }, 404);
    await confirmSubscription(id);
    return c.json({ confirmed: true });
  })

  .post("/:token/unsubscribe", rateLimit(30, 60), async (c) => {
    const id = await subscriberId(c.req.param("token"));
    if (id === null) return c.json({ error: INVALID }, 404);
    await removeSubscription(id);
    return c.json({ ok: true });
  });
