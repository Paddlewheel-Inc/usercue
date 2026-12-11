import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { InboundError, inboundSecret, noteInbound, processInbound } from "../inbound";
import { maintenanceState } from "../maintenance";
import { verifyWebhookSignature } from "../signatures";

interface PostboundEvent {
  type?: string;
  data?: { email_id?: string };
}

export const inbound = new Hono().post(
  "/postbound",
  bodyLimit({ maxSize: 64 * 1024 }),
  async (c) => {
    const secret = await inboundSecret();
    if (!secret) return c.json({ error: "Not found" }, 404);

    const body = await c.req.text();
    const verified = verifyWebhookSignature(
      secret,
      {
        id: c.req.header("webhook-id") ?? "",
        timestamp: c.req.header("webhook-timestamp") ?? "",
        signature: c.req.header("webhook-signature") ?? "",
      },
      body,
    );
    if (!verified) {
      noteInbound(
        false,
        "A request failed the signature check. Paste the signing secret from the same Postbound webhook.",
      );
      return c.json({ error: "Invalid signature" }, 401);
    }

    if ((await maintenanceState()).enabled) {
      noteInbound(false, "Maintenance mode is on, so the email was refused for now.");
      return c.json({ error: "Maintenance mode is on. Try again later.", maintenance: true }, 503);
    }

    let event: PostboundEvent;
    try {
      event = JSON.parse(body) as PostboundEvent;
    } catch {
      return c.json({ error: "Invalid payload" }, 400);
    }
    if (!event || typeof event !== "object") return c.json({ error: "Invalid payload" }, 400);
    const emailId = event.data?.email_id;
    if (event.type !== "email.received") return c.json({ ok: true });
    if (typeof emailId !== "string" || !emailId || emailId.length > 256)
      return c.json({ error: "Invalid email ID" }, 400);

    try {
      const result = await processInbound(emailId);
      noteInbound(result.ok, result.message);
    } catch (error) {
      if (error instanceof InboundError) {
        noteInbound(false, error.message);
        return c.json({ error: error.message }, 502);
      }
      noteInbound(false, "Could not save the request. Check the server logs.");
      throw error;
    }
    return c.json({ ok: true });
  },
);
