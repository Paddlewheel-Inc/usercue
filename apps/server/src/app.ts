import { Hono } from "hono";
import { compress } from "hono/compress";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { EMBED_SCRIPT, publishedUpdates } from "./embed";
import { announceChanges } from "./live";
import { maintenanceGate, maintenanceGateForCookies } from "./maintenance";
import {
  type AppEnv,
  identify,
  refuseBotAccountChanges,
  requireApiKey,
  sameOriginWrites,
  toPublicUser,
} from "./middleware";
import { account } from "./routes/account";
import { ai } from "./routes/ai";
import { appAuth, appSignInSettingsRoutes, ssoPages } from "./routes/appSignIn";
import { auth } from "./routes/auth";
import { automod } from "./routes/automod";
import { autoReplies } from "./routes/autoReplies";
import { backup } from "./routes/backup";
import { boardForms } from "./routes/boardForms";
import { boards } from "./routes/boards";
import { bots } from "./routes/bots";
import { captcha } from "./routes/captcha";
import { changelog } from "./routes/changelog";
import { changelogSubscribers } from "./routes/changelogSubscribers";
import { comments } from "./routes/comments";
import { community } from "./routes/community";
import { customize } from "./routes/customize";
import { discordEmbeds } from "./routes/discordEmbeds";
import { discordRoles } from "./routes/discordRoles";
import { emailIn } from "./routes/emailIn";
import { emailPolicy } from "./routes/emailPolicy";
import { emailTemplates } from "./routes/emailTemplates";
import { follows } from "./routes/follows";
import { github, githubPosts, githubWebhook } from "./routes/github";
import { health } from "./routes/health";
import { icons } from "./routes/icons";
import { inbound } from "./routes/inbound";
import { integrations } from "./routes/integrations";
import { issuePosts, jiraWebhook, linearWebhook, trackers } from "./routes/issues";
import { links } from "./routes/links";
import { maintenance } from "./routes/maintenance";
import { messages } from "./routes/messages";
import { notifications } from "./routes/notifications";
import { oauth, oauthProviders } from "./routes/oauth";
import { og } from "./routes/og";
import { onboarding } from "./routes/onboarding";
import { passkeys } from "./routes/passkeys";
import { password } from "./routes/password";
import { people } from "./routes/people";
import { postArchive } from "./routes/postArchive";
import { postCard } from "./routes/postCard";
import { postLinkPreview } from "./routes/postLinkPreview";
import { postPins } from "./routes/postPins";
import { posts } from "./routes/posts";
import { postVisibility } from "./routes/postVisibility";
import { presence } from "./routes/presence";
import { previews } from "./routes/previews";
import { profiles } from "./routes/profiles";
import { postCards, projectManagement } from "./routes/projectManagement";
import { recap } from "./routes/recap";
import { reports } from "./routes/reports";
import { rules } from "./routes/rules";
import { security } from "./routes/security";
import { settings } from "./routes/settings";
import { staffPage } from "./routes/staffPage";
import { tags } from "./routes/tags";
import { tasks } from "./routes/tasks";
import { teamBoard } from "./routes/teamBoard";
import { triage } from "./routes/triage";
import { twoFactor } from "./routes/twoFactor";
import { unsubscribe } from "./routes/unsubscribe";
import { updates } from "./routes/updates";
import { uploadedFiles, uploads } from "./routes/uploads";
import { views } from "./routes/views";
import { warnings } from "./routes/warnings";
import { workflow } from "./routes/workflow";
import { SecretKeyError } from "./secret";
import { versionRoutes } from "./version";
import { guardPostPaths } from "./visibility";

const publicApi = new Hono<AppEnv>()
  .use("*", requireApiKey)
  .use("/auth/*", refuseBotAccountChanges)
  .use("*", maintenanceGate)
  .use("/posts/*", guardPostPaths)
  .route("/workflow", workflow)
  .route("/boards", boards)
  .route("/boards", boardForms)
  .route("/posts", triage)
  .route("/posts", githubPosts)
  .route("/posts", issuePosts)
  .route("/posts", previews)
  .route("/posts", postPins)
  .route("/posts", postArchive)
  .route("/posts", follows)
  .route("/posts", postVisibility)
  .route("/posts", posts)
  .route("/comments", comments)
  .route("/tags", tags)
  .route("/settings", health)
  .route("/settings/app-sign-in", appSignInSettingsRoutes)
  .route("/settings/bots", bots)
  .route("/settings", warnings)
  .route("/settings", emailPolicy)
  .route("/settings", emailTemplates)
  .route("/settings", postCard)
  .route("/settings", discordEmbeds)
  .route("/settings", settings)
  .route("/integrations", integrations)
  .route("/changelog", changelog)
  .route("/tasks", tasks)
  .route("/team-board", teamBoard)
  .route("/auto-replies", autoReplies)
  .route("/rules", rules)
  .route("/automod", automod)
  .route("/links", links)
  .route("/icons", icons)
  .route("/customize", customize)
  .route("/community", community)
  .route("/maintenance", maintenance)
  .route("/staff-page", staffPage)
  .route("/auth", oauthProviders)
  .route("/backup", backup)
  .route("/reports", reports)
  .route("/uploads", uploads)
  .get("/me", (c) => {
    const user = c.get("user");
    return user ? c.json(toPublicUser(user)) : c.json({ error: "Unauthorized" }, 401);
  });

const api = new Hono<AppEnv>()
  .use(identify)
  .use(maintenanceGateForCookies)
  .use("/posts/*", guardPostPaths)
  .route("/v1", publicApi)
  .route("/auth", auth)
  .route("/auth", oauth)
  .route("/auth", password)
  .route("/auth", twoFactor)
  .route("/auth", passkeys)
  .route("/auth", account)
  .route("/auth", appAuth)
  .route("/captcha", captcha)
  .route("/workflow", workflow)
  .route("/boards", boards)
  .route("/boards", boardForms)
  .route("/posts", triage)
  .route("/posts", githubPosts)
  .route("/posts", issuePosts)
  .route("/posts", previews)
  .route("/posts", postLinkPreview)
  .route("/posts", postPins)
  .route("/posts", postArchive)
  .route("/posts", follows)
  .route("/posts", postVisibility)
  .route("/posts", postCards)
  .route("/posts", posts)
  .route("/changelog", changelog)
  .route("/tasks", tasks)
  .route("/notifications", notifications)
  .route("/messages", messages)
  .route("/team-board", teamBoard)
  .route("/onboarding", onboarding)
  .route("/presence", presence)
  .route("/discord-roles", discordRoles)
  .route("/project-management", projectManagement)
  .route("/unsubscribe", unsubscribe)
  .route("/changelog-subscribers", changelogSubscribers)
  .route("/people", people)
  .route("/profiles", profiles)
  .route("/reports", reports)
  .route("/community", community)
  .route("/og", og)
  .route("/settings", emailPolicy)
  .route("/settings", emailTemplates)
  .route("/settings", postCard)
  .route("/settings", discordEmbeds)
  .route("/settings", emailIn)
  .route("/settings", health)
  .route("/settings/app-sign-in", appSignInSettingsRoutes)
  .route("/settings/bots", bots)
  .route("/settings", warnings)
  .route("/settings", settings)
  .route("/security", security)
  .route("/maintenance", maintenance)
  .route("/tags", tags)
  .route("/auto-replies", autoReplies)
  .route("/rules", rules)
  .route("/automod", automod)
  .route("/staff-page", staffPage)
  .route("/recap", recap)
  .route("/uploads", uploads)
  .route("/views", views)
  .route("/ai", ai)
  .route("/integrations", integrations)
  .route("/customize", customize)
  .route("/icons", icons)
  .route("/links", links)
  .route("/github", github)
  .route("/trackers", trackers)
  .route("/backup", backup)
  .route("/updates", updates);

const UNSTORABLE_TEXT_ERRORS = new Set(["22021", "22P05"]);
const isUnstorableText = (err: Error) =>
  UNSTORABLE_TEXT_ERRORS.has(String((err as { errno?: unknown }).errno));

const isEmbedPath = (path: string) => /^\/embed\/(?:feedback|roadmap|changelog)\/?$/.test(path);

export const app = new Hono()
  .use(compress())
  .use((c, next) =>
    secureHeaders({
      xFrameOptions: isEmbedPath(c.req.path) ? false : "SAMEORIGIN",
      crossOriginResourcePolicy: c.req.path === "/api/embed.js" ? "cross-origin" : "same-origin",
    })(c, next),
  )
  .get("/api/embed.js", (c) =>
    c.body(EMBED_SCRIPT, 200, {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    }),
  )
  .get("/api/embed/updates", async (c) =>
    c.json({ published: await publishedUpdates() }, 200, {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    }),
  )
  .use("/api/*", announceChanges)
  .route("/api/inbound", inbound)
  .route("/api/github", githubWebhook)
  .route("/api/linear", linearWebhook)
  .route("/api/jira", jiraWebhook)
  .use("/api/*", sameOriginWrites)
  .route("/api", versionRoutes)
  .route("/api", api)
  .route("/sso", ssoPages)
  .route("/uploads", uploadedFiles)
  .all("/uploads/*", (c) => c.notFound())
  .onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    const request = `${c.req.method} ${c.req.path}`;
    if (isUnstorableText(err)) {
      console.warn(`${request} refused text the database can't store: ${err.message}`);
      return c.json(
        {
          error:
            "The request contains a character that can't be saved, such as a NUL character. Remove it and try again.",
        },
        400,
      );
    }
    if (err instanceof SecretKeyError) {
      console.error(`${request} failed: ${err.message}`);
      return c.json(
        {
          error:
            "A saved secret can't be read because the encryption key changed. Save it again in Settings.",
        },
        500,
      );
    }
    console.error(`${request} failed:`, err);
    return c.json({ error: "Something went wrong on the server. Try again in a moment." }, 500);
  });

app.get("/post/:file{[0-9]+\\.json}", (c) =>
  app.request(
    `/api/posts/${c.req.param("file").slice(0, -".json".length)}`,
    { headers: c.req.raw.headers },
    c.env,
  ),
);

export type AppType = typeof app;
