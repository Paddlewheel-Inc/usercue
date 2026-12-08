import { vValidator } from "@hono/valibot-validator";
import { ERROR_PAGE_LIMITS, PLAN_FEATURE_META } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import {
  appIconUrl,
  appIconVersion,
  checkAppIcon,
  defaultAppIcon,
  isAppIconSize,
  renderAppIcon,
  saveAppIcon,
  webManifest,
} from "../appIcon";
import { recordAudit } from "../audit";
import { brandingState, saveBrandingHidden } from "../customize";
import { currentPlan } from "../entitlements";
import { errorPages, saveErrorPages } from "../errorPages";
import { type AppEnv, requirePermission } from "../middleware";
import { workspaceBranding } from "../workspace";

const title = v.pipe(v.string(), v.trim(), v.maxLength(ERROR_PAGE_LIMITS.title));
const message = v.pipe(v.string(), v.trim(), v.maxLength(ERROR_PAGE_LIMITS.message));

async function brandingSnapshot() {
  const state = await brandingState();
  const plan = await currentPlan();
  return {
    allowed: state.allowed,
    hidden: state.hidden,
    requested: state.requested,
    planLabel: plan.entitlements.label,
    lockedMessage: state.allowed ? null : PLAN_FEATURE_META.hideBranding.locked,
  };
}

export const customize = new Hono<AppEnv>()
  .get("/site", async (c) => {
    const branding = await brandingState();
    return c.json({ hideBranding: branding.hidden });
  })

  .get("/branding", requirePermission("manage_branding"), async (c) =>
    c.json(await brandingSnapshot()),
  )

  .patch(
    "/branding",
    requirePermission("manage_branding"),
    vValidator("json", v.object({ hidden: v.boolean() })),
    async (c) => {
      const { hidden } = c.req.valid("json");
      if (!(await saveBrandingHidden(hidden))) {
        return c.json(
          { error: PLAN_FEATURE_META.hideBranding.locked, code: "plan_feature" as const },
          403,
        );
      }
      await recordAudit(
        c,
        "branding.updated",
        hidden ? "Hid UserCue branding" : "Showed UserCue branding",
      );
      return c.json(await brandingSnapshot());
    },
  )

  .get("/error-pages", async (c) => c.json(await errorPages()))

  .put(
    "/error-pages",
    requirePermission("manage_branding"),
    vValidator(
      "json",
      v.object({
        notFound: v.object({ enabled: v.boolean(), title, message }),
        error: v.object({ title, message }),
      }),
    ),
    async (c) => {
      const pages = await saveErrorPages(c.req.valid("json"));
      await recordAudit(c, "branding.updated", "Changed the error pages");
      return c.json(pages);
    },
  )

  .get("/manifest.webmanifest", async (c) => {
    const manifest = await webManifest(await workspaceBranding());
    return c.body(JSON.stringify(manifest), 200, {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "no-cache",
    });
  })

  .get("/app-icon/:file", async (c) => {
    const match = /^(\d+)\.png$/.exec(c.req.param("file"));
    const size = Number(match?.[1]);
    if (!isAppIconSize(size)) return c.notFound();
    const url = await appIconUrl();
    const png = url ? await renderAppIcon(url, size) : null;
    if (!png) return c.redirect(defaultAppIcon(size), 302);
    return new Response(png as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control":
          c.req.query("v") === appIconVersion(url ?? "")
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  })

  .get("/app-icon", requirePermission("manage_branding"), async (c) => {
    const url = await appIconUrl();
    return c.json({ url, version: url ? appIconVersion(url) : null });
  })

  .put(
    "/app-icon",
    requirePermission("manage_branding"),
    vValidator("json", v.object({ url: v.pipe(v.string(), v.trim(), v.maxLength(200)) })),
    async (c) => {
      const { url } = c.req.valid("json");
      if (url) {
        const problem = await checkAppIcon(url);
        if (problem) return c.json({ error: problem }, 400);
      }
      await saveAppIcon(url);
      await recordAudit(
        c,
        "branding.updated",
        url ? "Changed the app icon" : "Reset the app icon to the default",
      );
      return c.json({ url: url || null, version: url ? appIconVersion(url) : null });
    },
  );
