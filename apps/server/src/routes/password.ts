import { Hono } from "hono";
import * as v from "valibot";
import { checkCaptcha } from "../captcha";
import { db } from "../db";
import { emailEnabled, sendEmail } from "../mail";
import { type AppEnv, clientIp, rateLimit } from "../middleware";
import { publicOrigin } from "../oauth";
import { emailOrigin } from "../origin";
import { completeReset, createResetToken, lookupReset, resetUrl } from "../password-reset";
import { fixedWindow } from "../request-limit";
import { parsePermissions } from "../roles";
import { securitySettings } from "../security-settings";
import { vValidator } from "../validator";
import { oauthOnly } from "../workspace";

const perAddress = fixedWindow(3, 60 * 60);
const perNetwork = fixedWindow(20, 60 * 60);

const findAccount = db.query<{
  id: number;
  email: string;
  suspended: number;
  permissions: string | null;
}>(
  `SELECT u.id, u.email, u.suspended,
          COALESCE((
            SELECT jsonb_agg(DISTINCT perm)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            CROSS JOIN LATERAL jsonb_array_elements_text(r.permissions::jsonb) AS perm
            WHERE ur.user_id = u.id
          ), '[]'::jsonb)::text AS permissions
   FROM users u WHERE u.email = ? AND u.kind = 'person'`,
);

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );

const RESET_COPY = {
  subject: "Reset your password",
  heading: "Reset your password",
  intro:
    "Use this link within an hour to choose a new password. It works once. If you did not ask for this, you can ignore this email.",
};

export async function sendResetEmail(
  to: string,
  url: string,
  copy: { subject: string; heading: string; intro: string } = RESET_COPY,
) {
  const link = escapeHtml(url);
  return sendEmail({
    to,
    subject: copy.subject,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">${escapeHtml(copy.heading)}</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 20px">
    ${escapeHtml(copy.intro)}
  </p>
  <p style="margin:0 0 24px">
    <a href="${link}" style="display:inline-block;background:#ff2b87;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:999px">
      Choose a new password
    </a>
  </p>
  <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:0;word-break:break-all">${link}</p>
</div>`,
  });
}

async function resetAllowed(staff: boolean, byOwner: boolean) {
  if (byOwner || !staff) return true;
  return !(await securitySettings()).staffResetNeedsOwner;
}

const tokenParam = v.object({ token: v.pipe(v.string(), v.maxLength(200)) });

export const password = new Hono<AppEnv>()
  .post(
    "/password/forgot",
    rateLimit(5, 60),
    vValidator(
      "json",
      v.object({
        email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email(), v.maxLength(320)),
        captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
      }),
    ),
    async (c) => {
      const { email, captchaToken } = c.req.valid("json");
      const captchaFailure = await checkCaptcha(c, "login", captchaToken);
      if (captchaFailure) return captchaFailure;
      const ip = clientIp(c);
      if ((ip && !perNetwork(ip)) || !perAddress(email)) {
        c.header("Retry-After", "3600");
        return c.json({ error: "Too many reset requests. Try again later." }, 429);
      }

      const settings = await securitySettings();
      const canEmail = (await emailEnabled()) && !(await oauthOnly());
      const origin = emailOrigin(publicOrigin(c));
      const reply = {
        ok: true as const,
        emailAvailable: canEmail && Boolean(origin),
        staffAskOwner: settings.staffResetNeedsOwner,
      };
      if (!reply.emailAvailable || !origin) return c.json(reply);

      const account = await findAccount.get(email);
      if (!account || account.suspended) return c.json(reply);
      const staff = parsePermissions(account.permissions).includes("dashboard");
      if (!(await resetAllowed(staff, false))) return c.json(reply);

      const token = await createResetToken(account.id, null);
      void sendResetEmail(account.email, resetUrl(origin, token))
        .then((result) => {
          if (!result.sent) console.error("Could not send reset email:", result.error);
        })
        .catch((error: unknown) => console.error("Could not send reset email:", error));
      return c.json(reply);
    },
  )

  .get("/password/reset/:token", rateLimit(20, 60), vValidator("param", tokenParam), async (c) => {
    const reset = await lookupReset(c.req.valid("param").token);
    if (!reset || !(await resetAllowed(reset.staff, reset.byOwner))) {
      return c.json({ error: "This reset link is invalid or has expired." }, 404);
    }
    return c.json({ email: reset.email });
  })

  .post(
    "/password/reset/:token",
    rateLimit(10, 60),
    vValidator("param", tokenParam),
    vValidator(
      "json",
      v.object({ password: v.pipe(v.string(), v.minLength(8), v.maxLength(200)) }),
    ),
    async (c) => {
      const reset = await lookupReset(c.req.valid("param").token);
      if (!reset || !(await resetAllowed(reset.staff, reset.byOwner))) {
        return c.json({ error: "This reset link is invalid or has expired." }, 404);
      }
      const hash = await Bun.password.hash(c.req.valid("json").password);
      if (!(await completeReset(reset.id, hash))) {
        return c.json({ error: "This reset link is invalid or has expired." }, 404);
      }
      return c.json({ ok: true as const });
    },
  );
