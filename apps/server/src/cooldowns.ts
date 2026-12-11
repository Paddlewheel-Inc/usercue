import { COOLDOWN_CODE, COOLDOWN_MAX_SECONDS, formatWait } from "@usercue/shared";
import type { Context } from "hono";
import { db } from "./db";
import { type AppEnv, clientIp } from "./middleware";
import { hasPermission } from "./roles";
import { hashSecret } from "./secret";

export type CooldownKind = "post" | "comment";

export interface Cooldown {
  kind: CooldownKind;
  actor: string;
  seconds: number;
}

const NOUNS: Record<CooldownKind, string> = { post: "suggestion", comment: "comment" };

const readSettings = db.query<{ post: number; comment: number }>(
  `SELECT post_cooldown_seconds AS post, comment_cooldown_seconds AS comment
   FROM workspace WHERE id = 1`,
);
const writePost = db.query("UPDATE workspace SET post_cooldown_seconds = ? WHERE id = 1");
const writeComment = db.query("UPDATE workspace SET comment_cooldown_seconds = ? WHERE id = 1");
const lockActor = db.query("SELECT pg_advisory_xact_lock(2, hashtext(?))");
const readLast = db.query<{ last_at: number }>(
  "SELECT last_at FROM action_cooldowns WHERE actor = ? AND kind = ?",
);
const saveLast = db.query(
  `INSERT INTO action_cooldowns (actor, kind, last_at) VALUES (?, ?, ?)
   ON CONFLICT (actor, kind) DO UPDATE SET last_at = EXCLUDED.last_at`,
);
const pruneExpired = db.query(
  `DELETE FROM action_cooldowns WHERE ctid IN (
     SELECT ctid FROM action_cooldowns WHERE last_at < ? LIMIT 500 FOR UPDATE SKIP LOCKED
   )`,
);

const clamp = (seconds: number) => Math.max(0, Math.min(COOLDOWN_MAX_SECONDS, Math.floor(seconds)));

export async function cooldownSettings() {
  const row = await readSettings.get();
  return { postCooldownSeconds: row?.post ?? 0, commentCooldownSeconds: row?.comment ?? 0 };
}

export async function setCooldowns(patch: {
  postCooldownSeconds?: number;
  commentCooldownSeconds?: number;
}) {
  if (patch.postCooldownSeconds !== undefined) {
    await writePost.run(clamp(patch.postCooldownSeconds));
  }
  if (patch.commentCooldownSeconds !== undefined) {
    await writeComment.run(clamp(patch.commentCooldownSeconds));
  }
}

function actorKey(c: Context<AppEnv>): string {
  const user = c.get("user");
  if (user) return `user:${user.id}`;
  const ip = clientIp(c);
  return ip ? `ip:${hashSecret(ip)}` : `visitor:${c.get("visitorId")}`;
}

export async function cooldownFor(
  c: Context<AppEnv>,
  kind: CooldownKind,
): Promise<Cooldown | null> {
  if (hasPermission(c.get("user")?.permissions, "skip_cooldowns")) return null;
  const settings = await readSettings.get();
  const seconds = settings?.[kind] ?? 0;
  if (seconds <= 0) return null;
  return { kind, seconds, actor: actorKey(c) };
}

export async function claimCooldown(
  cooldown: Cooldown | null,
  now = Math.floor(Date.now() / 1000),
): Promise<number> {
  if (!cooldown) return 0;
  await lockActor.get(`${cooldown.kind}:${cooldown.actor}`);
  const last = await readLast.get(cooldown.actor, cooldown.kind);
  const wait = last ? last.last_at + cooldown.seconds - now : 0;
  if (wait > 0) return wait;
  await saveLast.run(cooldown.actor, cooldown.kind, now);
  await pruneExpired.run(now - COOLDOWN_MAX_SECONDS);
  return 0;
}

export function cooldownRefusal(c: Context<AppEnv>, kind: CooldownKind, wait: number) {
  c.header("Retry-After", String(wait));
  return c.json(
    {
      error: `You can post another ${NOUNS[kind]} in ${formatWait(wait)}.`,
      code: COOLDOWN_CODE,
      retryAfter: wait,
    },
    429,
  );
}
