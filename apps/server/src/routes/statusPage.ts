import { vValidator } from "@hono/valibot-validator";
import { STATUS_PAGE_LIMITS } from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import {
  addressProblem,
  checkMonitor,
  countMonitors,
  createMonitor,
  deleteMonitor,
  findMonitor,
  listMonitors,
  parseMonitorUrl,
  reorderMonitors,
  updateMonitor,
} from "../monitors";
import { hasPermission } from "../roles";

const DEFAULT_TITLE = "System status";

const readPage = db.query<{
  status_page: number;
  status_page_title: string;
  status_page_intro: string;
}>("SELECT status_page, status_page_title, status_page_intro FROM workspace WHERE id = 1");
const writePage = db.query(
  "UPDATE workspace SET status_page = ?, status_page_title = ?, status_page_intro = ? WHERE id = 1",
);

export async function statusPageEnabled() {
  return (await readPage.get())?.status_page === 1;
}

async function pageSettings() {
  const row = await readPage.get();
  return {
    enabled: row?.status_page === 1,
    title: row?.status_page_title ?? "",
    intro: row?.status_page_intro ?? "",
  };
}

const canManage = (c: Context<AppEnv>) => {
  const user = c.get("user");
  return Boolean(user && !user.suspended && hasPermission(user.permissions, "manage_settings"));
};

const manage = requirePermission("manage_settings");
const monitorBody = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(STATUS_PAGE_LIMITS.name)),
  url: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(STATUS_PAGE_LIMITS.url)),
});
const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/)) });
const recentChecks = new Map<number, number>();

async function checkUrl(value: string) {
  const url = parseMonitorUrl(value);
  if (!url) return { error: "Enter a web address that starts with https:// or http://." } as const;
  const problem = await addressProblem(url);
  if (problem) return { error: problem } as const;
  return { url } as const;
}

async function settingsSnapshot() {
  return { ...(await pageSettings()), monitors: await listMonitors(true) };
}

export const statusPage = new Hono<AppEnv>()
  .get("/", async (c) => {
    const page = await pageSettings();
    if (!page.enabled && !canManage(c)) return c.json({ error: "Not found" }, 404);
    const monitors = await listMonitors(false);
    c.header("Cache-Control", "no-store");
    return c.json({
      enabled: page.enabled,
      title: page.title || DEFAULT_TITLE,
      intro: page.intro,
      monitors,
    });
  })

  .get("/settings", manage, async (c) => c.json(await settingsSnapshot()))

  .put(
    "/settings",
    manage,
    vValidator(
      "json",
      v.object({
        enabled: v.boolean(),
        title: v.pipe(v.string(), v.trim(), v.maxLength(STATUS_PAGE_LIMITS.title)),
        intro: v.pipe(v.string(), v.trim(), v.maxLength(STATUS_PAGE_LIMITS.intro)),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
      const wasEnabled = await statusPageEnabled();
      await writePage.run(body.enabled ? 1 : 0, body.title, body.intro);
      await recordAudit(
        c,
        "settings.updated",
        body.enabled === wasEnabled
          ? "Changed the status page"
          : body.enabled
            ? "Turned on the status page"
            : "Turned off the status page",
      );
      return c.json(await settingsSnapshot());
    },
  )

  .post("/monitors", manage, vValidator("json", monitorBody), async (c) => {
    const { name, url: raw } = c.req.valid("json");
    if ((await countMonitors()) >= STATUS_PAGE_LIMITS.monitors) {
      return c.json(
        { error: `A status page holds up to ${STATUS_PAGE_LIMITS.monitors} services.` },
        400,
      );
    }
    const checked = await checkUrl(raw);
    if ("error" in checked) return c.json({ error: checked.error }, 400);
    const id = await createMonitor(name, checked.url);
    if (!id) return c.json({ error: "Could not add the service." }, 500);
    await checkMonitor({ id, url: checked.url.href, state: "unknown" });
    await recordAudit(c, "settings.updated", `Added ${name} to the status page`);
    return c.json(await settingsSnapshot(), 201);
  })

  .patch(
    "/monitors/:id",
    manage,
    vValidator("param", idParam),
    vValidator("json", monitorBody),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      const { name, url: raw } = c.req.valid("json");
      const before = await findMonitor(id);
      if (!before) return c.json({ error: "Service not found" }, 404);
      const checked = await checkUrl(raw);
      if ("error" in checked) return c.json({ error: checked.error }, 400);
      await updateMonitor(id, name, checked.url);
      if (before.url !== checked.url.href) {
        await checkMonitor({ id, url: checked.url.href, state: "unknown" });
      }
      await recordAudit(c, "settings.updated", `Changed ${name} on the status page`);
      return c.json(await settingsSnapshot());
    },
  )

  .delete("/monitors/:id", manage, vValidator("param", idParam), async (c) => {
    const id = Number(c.req.valid("param").id);
    const before = await findMonitor(id);
    if (!before || !(await deleteMonitor(id))) return c.json({ error: "Service not found" }, 404);
    await recordAudit(c, "settings.updated", `Removed ${before.name} from the status page`);
    return c.json(await settingsSnapshot());
  })

  .post("/monitors/:id/check", manage, vValidator("param", idParam), async (c) => {
    const id = Number(c.req.valid("param").id);
    const monitor = await findMonitor(id);
    if (!monitor) return c.json({ error: "Service not found" }, 404);
    const last = recentChecks.get(id) ?? 0;
    if (Date.now() - last < 10_000) {
      return c.json({ error: "Wait a few seconds before checking again." }, 429);
    }
    recentChecks.set(id, Date.now());
    await checkMonitor(monitor);
    return c.json(await settingsSnapshot());
  })

  .put(
    "/monitors/order",
    manage,
    vValidator(
      "json",
      v.object({
        ids: v.pipe(
          v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
          v.maxLength(STATUS_PAGE_LIMITS.monitors),
        ),
      }),
    ),
    async (c) => {
      const { ids } = c.req.valid("json");
      const current = await listMonitors(false);
      const known = new Set(current.map((row) => row.id));
      const complete =
        ids.length === current.length &&
        new Set(ids).size === ids.length &&
        ids.every((id) => known.has(id));
      if (!complete) return c.json({ error: "Send every service once, in the new order." }, 400);
      await reorderMonitors(ids);
      return c.json(await settingsSnapshot());
    },
  );
