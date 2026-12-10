import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { renderTemplateCard } from "../og";
import {
  POST_CARD_LIMIT,
  postCardProblem,
  postCardTemplate,
  resetPostCardTemplate,
  STARTER_POST_CARD,
  savePostCardTemplate,
} from "../postCard";
import { vValidator } from "../validator";
import { workspaceBranding } from "../workspace";

const upload = v.object({
  svg: v.pipe(v.string(), v.maxLength(POST_CARD_LIMIT, "Use an SVG under 2 MB.")),
});

const sample = async () => ({
  title: "Dark mode for the dashboard",
  description: "It would be easier on the eyes when we triage at night.",
  status: "Planned",
  board: "Feature requests",
  author: "Sam",
  site: (await workspaceBranding()).name,
});

export const postCard = new Hono<AppEnv>()
  .get("/post-card", requirePermission("manage_branding"), async (c) =>
    c.json({ custom: (await postCardTemplate()) !== null }),
  )

  .get("/post-card/template.svg", requirePermission("manage_branding"), async (c) =>
    c.body((await postCardTemplate()) ?? STARTER_POST_CARD, 200, {
      "Content-Type": "image/svg+xml",
      "Content-Disposition": 'attachment; filename="post-card.svg"',
      "Content-Security-Policy": "sandbox; default-src 'none'",
    }),
  )

  .get("/post-card/preview.png", requirePermission("manage_branding"), async (c) => {
    const svg = (await postCardTemplate()) ?? STARTER_POST_CARD;
    const png = await renderTemplateCard(svg, await sample());
    return new Response(png as unknown as BodyInit, {
      headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
    });
  })

  .put(
    "/post-card",
    requirePermission("manage_branding"),
    rateLimit(20, 60),
    vValidator("json", upload),
    async (c) => {
      const { svg } = c.req.valid("json");
      const problem = postCardProblem(svg);
      if (problem) return c.json({ error: problem }, 400);
      try {
        await renderTemplateCard(svg, await sample());
      } catch {
        return c.json({ error: "We couldn't draw that SVG. Export it again and upload it." }, 400);
      }
      await savePostCardTemplate(svg);
      await recordAudit(c, "settings.updated", "Uploaded a post link preview template");
      return c.json({ custom: true });
    },
  )

  .delete("/post-card", requirePermission("manage_branding"), async (c) => {
    await resetPostCardTemplate();
    await recordAudit(c, "settings.updated", "Removed the post link preview template");
    return c.json({ custom: false });
  });
