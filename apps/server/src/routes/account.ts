import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import { deleteOwnAccount, sendAccountDeletedEmail } from "../account-deletion";
import { type AppEnv, rateLimit, requireDirectSession, requireUser } from "../middleware";
import { deletionCheckError } from "../two-factor";

export const account = new Hono<AppEnv>().delete(
  "/account",
  requireUser,
  requireDirectSession,
  rateLimit(5, 60),
  async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const checkError = await deletionCheckError(c);
    if (checkError) return checkError;
    const result = await deleteOwnAccount(user.id);
    if (result.status === "missing") return c.json({ error: "Unauthorized" }, 401);
    if (result.status === "primary_owner") {
      return c.json(
        {
          error:
            "You're the primary owner. Make another owner the primary owner in Settings, then delete your account.",
        },
        400,
      );
    }
    if (result.status === "last_owner") {
      return c.json(
        {
          error:
            "You're the only active owner. Give someone else the Owner role first, then delete your account.",
        },
        400,
      );
    }
    deleteCookie(c, "sid", { path: "/" });
    void sendAccountDeletedEmail(result.email)
      .then((sent) => {
        if (sent.error) console.error("Could not send the account deleted email:", sent.error);
      })
      .catch((error: unknown) => console.error("Could not send the account deleted email:", error));
    return c.json({ ok: true as const });
  },
);
