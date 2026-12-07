import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requireTeam, requireUser, type SessionUser } from "../middleware";
import { isActiveOwner, listOwners, primaryOwnerId, setPrimaryOwner } from "../primary-owner";
import { hasOwnerRole } from "../roles";

const lockWorkspace = db.query("SELECT id FROM workspace WHERE id = 1 FOR UPDATE");
const findName = db.query<{ name: string }>("SELECT name FROM users WHERE id = ?");

async function securityPayload(user: SessionUser) {
  const primary = await primaryOwnerId();
  const owner = await hasOwnerRole(user.roles);
  return {
    primaryOwnerId: primary,
    isPrimaryOwner: primary === user.id,
    isOwner: owner,
    owners: owner ? await listOwners() : [],
  };
}

export const security = new Hono<AppEnv>()
  .get("/", requireTeam, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json(await securityPayload(user));
  })

  .post(
    "/primary-owner",
    requireUser,
    vValidator("json", v.object({ userId: v.pipe(v.number(), v.integer(), v.minValue(1)) })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { userId } = c.req.valid("json");
      const outcome = await db.transaction(async () => {
        await lockWorkspace.get();
        if ((await primaryOwnerId()) !== user.id) return "not-primary" as const;
        if (userId === user.id) return "not-owner" as const;
        if (!(await isActiveOwner(userId))) return "not-owner" as const;
        await setPrimaryOwner(userId);
        return "ok" as const;
      });
      if (outcome === "not-primary") {
        return c.json({ error: "Only the primary owner can hand over primary ownership." }, 403);
      }
      if (outcome === "not-owner") {
        return c.json({ error: "Pick an active owner to become the primary owner." }, 400);
      }
      const name = (await findName.get(userId))?.name ?? `user #${userId}`;
      await recordAudit(c, "user.primary_owner", `Made ${name} the primary owner`);
      return c.json(await securityPayload(user));
    },
  );
