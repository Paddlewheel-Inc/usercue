import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

const databaseUrl = process.env.TEST_DATABASE_URL;

const script = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { app } = await import("./apps/server/src/app.ts");
const { sessionKey } = await import("./apps/server/src/secret.ts");
const { ownerRoleId, memberRoleId } = await import("./apps/server/src/roles.ts");
const { runAutoArchive } = await import("./apps/server/src/archive.ts");
await initDb();

const addUser = db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id");
const addRole = db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING");
const addSession = db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)");
async function person(name, email, roleId, token) {
  const user = await addUser.get(name, email, roleId);
  await addRole.run(user.id, roleId);
  await addSession.run(sessionKey(token), user.id, Math.floor(Date.now() / 1000) + 3600);
  return user;
}
const owner = await person("Olive Owner", "olive@example.test", await ownerRoleId(), "owner-token");
const member = await person("jane@example.test", "jane@example.test", await memberRoleId(), "member-token");
const quiet = await person("Quiet Person", "quiet@example.test", await memberRoleId(), "quiet-token");

const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
const addPost = db.query(
  "INSERT INTO posts (board_id, title, body, status, author_name, author_id, vote_count) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
);
const memberPost = await addPost.get(board.id, "Dark mode", "<p>Please</p>", "open", "jane@example.test", member.id, 4);
const guestPost = await addPost.get(board.id, "Guest idea", "", "open", "Gus", null, 1);
const donePost = await addPost.get(board.id, "Shipped thing", "", "complete", "jane@example.test", member.id, 2);
const keptPost = await addPost.get(board.id, "Kept thing", "", "complete", "Gus", null, 0);
const freshPost = await addPost.get(board.id, "Fresh done", "", "complete", "Gus", null, 0);
const comment = await db.query(
  "INSERT INTO comments (post_id, author_name, author_id, body) VALUES (?, ?, ?, ?) RETURNING id",
).get(memberPost.id, "jane@example.test", member.id, "<p>See https://example.com/docs.</p>");
await db.query("INSERT INTO comments (post_id, author_name, body) VALUES (?, 'Gus', '<p>guest</p>')").run(guestPost.id);
const old = Math.floor(Date.now() / 1000) - 40 * 86400;
const addChange = db.query("INSERT INTO status_changes (post_id, status, actor_name, created_at) VALUES (?, 'complete', 'Team', ?)");
await addChange.run(donePost.id, old);
await addChange.run(keptPost.id, old);
await addChange.run(freshPost.id, Math.floor(Date.now() / 1000));

const call = async (method, path, { token, visitor, body } = {}) => {
  const cookies = [];
  if (token) cookies.push("sid=" + token);
  if (visitor) cookies.push("vid=" + visitor);
  const res = await app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookies.join("; ") },
    body: body && JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
};
const out = {};

const guestVisitor = "visitor-aaaaaaaaaaaaaaaa";
out.guestReport = (await call("POST", "/reports", { visitor: guestVisitor, body: { postId: memberPost.id, reason: "spam" } })).status;
out.guestAgain = (await call("POST", "/reports", { visitor: guestVisitor, body: { postId: memberPost.id, reason: "abuse" } })).status;
out.memberOwn = (await call("POST", "/reports", { token: "member-token", body: { postId: memberPost.id, reason: "spam" } })).status;
out.commentReport = (await call("POST", "/reports", { token: "quiet-token", body: { postId: memberPost.id, commentId: comment.id, reason: "other", details: "rude" } })).status;
out.wrongPost = (await call("POST", "/reports", { token: "quiet-token", body: { postId: guestPost.id, commentId: comment.id, reason: "other" } })).status;
out.badReason = (await call("POST", "/reports", { token: "quiet-token", body: { postId: guestPost.id, reason: "nope" } })).status;
out.memberList = (await call("GET", "/reports", { token: "member-token" })).status;
const listed = (await call("GET", "/reports", { token: "owner-token" })).json;
out.listed = listed.map((item) => ({ kind: item.kind, count: item.count, reasons: item.reasons.map((r) => r.reason), author: item.authorName }));
out.openCount = (await call("GET", "/reports/count", { token: "owner-token" })).json.open;
out.dismiss = (await call("POST", "/reports/resolve", { token: "owner-token", body: { postId: memberPost.id, action: "dismiss" } })).status;
out.deleteComment = (await call("POST", "/reports/resolve", { token: "owner-token", body: { postId: memberPost.id, commentId: comment.id, action: "delete" } })).status;
out.afterResolve = (await call("GET", "/reports/count", { token: "owner-token" })).json.open;
out.commentGone = (await db.query("SELECT COUNT(*)::int AS n FROM comments WHERE id = ?").get(comment.id)).n;
out.commentCount = (await db.query("SELECT comment_count FROM posts WHERE id = ?").get(memberPost.id)).comment_count;
await db.query("UPDATE workspace SET allow_guest_feedback = 0").run();
out.guestBlocked = (await call("POST", "/reports", { visitor: "visitor-bbbbbbbbbbbbbbbb", body: { postId: guestPost.id, reason: "spam" } })).status;
await db.query("UPDATE workspace SET allow_guest_feedback = 1").run();

out.memberPin = (await call("POST", "/posts/" + guestPost.id + "/pin", { token: "member-token", body: { pinned: true } })).status;
out.pin = (await call("POST", "/posts/" + guestPost.id + "/pin", { token: "owner-token", body: { pinned: true } })).status;
for (let i = 0; i < 4; i++) {
  const extra = await addPost.get(board.id, "Extra " + i, "", "open", "Gus", null, 0);
  await call("POST", "/posts/" + extra.id + "/pin", { token: "owner-token", body: { pinned: true } });
}
const sixth = await addPost.get(board.id, "Sixth", "", "open", "Gus", null, 0);
out.pinLimit = (await call("POST", "/posts/" + sixth.id + "/pin", { token: "owner-token", body: { pinned: true } })).status;
const boardList = (await call("GET", "/posts?board=ideas&sort=top")).json;
out.firstOnBoard = boardList[0].pinned;
out.unpinnedAfterPinned = boardList.findIndex((p) => !p.pinned) === 5;
const allList = (await call("GET", "/posts?sort=top")).json;
out.firstOverall = allList[0].title;
out.guidelines = (await call("PUT", "/boards/ideas/guidelines", { token: "owner-token", body: { guidelines: "Be **kind**" } })).status;
out.memberGuidelines = (await call("PUT", "/boards/ideas/guidelines", { token: "member-token", body: { guidelines: "x" } })).status;
out.boardGuidelines = (await call("GET", "/boards")).json[0].guidelines;

out.archiveOff = await runAutoArchive();
out.memberSettings = (await call("PATCH", "/community/settings", { token: "member-token", body: { autoArchiveDays: 30 } })).status;
out.settings = (await call("PATCH", "/community/settings", { token: "owner-token", body: { autoArchiveDays: 30, reportNotify: true } })).json;
out.lateReport = (await call("POST", "/reports", { token: "quiet-token", body: { postId: guestPost.id, reason: "spam" } })).status;
out.unarchiveKept = (await call("POST", "/posts/" + keptPost.id + "/archive", { token: "owner-token", body: { archived: true } })).status;
await call("POST", "/posts/" + keptPost.id + "/archive", { token: "owner-token", body: { archived: false } });
out.archived = await runAutoArchive();
const archivedTitles = (await db.query("SELECT title FROM posts WHERE archived_at IS NOT NULL ORDER BY id").all()).map((r) => r.title);
out.archivedTitles = archivedTitles;
out.publicHasDone = (await call("GET", "/posts?status=complete")).json.map((p) => p.title);
out.publicOnlyIgnored = (await call("GET", "/posts?status=complete&archived=only")).json.map((p) => p.title);
out.staffOnly = (await call("GET", "/posts?archived=only", { token: "owner-token" })).json.map((p) => p.title);
out.counts = (await call("GET", "/posts/counts")).json.complete;
out.detail = (await call("GET", "/posts/" + donePost.id)).json.archived;
await call("PATCH", "/posts/" + donePost.id, { token: "owner-token", body: { status: "open" } });
out.reopened = (await call("GET", "/posts/" + donePost.id)).json.archived;

await db.query("UPDATE posts SET assignee_id = ? WHERE id = ?").run(owner.id, guestPost.id);
out.publicAssignee = (await call("GET", "/posts?assignee=" + owner.id)).json.length > 1;
out.staffAssignee = (await call("GET", "/posts?assignee=" + owner.id, { token: "owner-token" })).json.length;
await db.query("INSERT INTO votes (post_id, voter_id, created_at) VALUES (?, 'v1', ?), (?, 'v2', ?)").run(sixth.id, Math.floor(Date.now() / 1000), sixth.id, Math.floor(Date.now() / 1000));
out.trending = (await call("GET", "/posts?sort=trending")).json[0].title;

const profile = (await call("GET", "/profiles/" + member.id)).json;
out.profile = { name: profile.name, hidden: profile.hidden, stats: profile.stats, posts: profile.posts.length, comments: profile.comments.length, roles: profile.roles.length, text: JSON.stringify(profile).includes("example.test") };
out.ownerRoles = (await call("GET", "/profiles/" + owner.id)).json.roles.length;
out.hide = (await call("PATCH", "/profiles/me", { token: "quiet-token", body: { visible: false } })).json;
out.hidden = (await call("GET", "/profiles/" + quiet.id)).json;
out.missing = (await call("GET", "/profiles/999999")).status;
out.notifications = (await db.query("SELECT COUNT(*)::int AS n FROM notifications WHERE kind = 'report'").get()).n;
console.log(JSON.stringify(out));
process.exit(0);
`;

test.skipIf(!databaseUrl)("reports, pins, guidelines, archiving and profiles", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `community_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn([process.execPath, "-e", script], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(`Community script failed: ${error}`);
    const result = JSON.parse(output.trim().split("\n").at(-1) ?? "{}");
    expect(result).toEqual({
      guestReport: 201,
      guestAgain: 409,
      memberOwn: 400,
      commentReport: 201,
      wrongPost: 404,
      badReason: 400,
      memberList: 403,
      listed: [
        { kind: "comment", count: 1, reasons: ["other"], author: "jane@example.test" },
        { kind: "post", count: 1, reasons: ["spam"], author: "jane@example.test" },
      ],
      openCount: 2,
      dismiss: 200,
      deleteComment: 200,
      afterResolve: 0,
      commentGone: 0,
      commentCount: 0,
      guestBlocked: 403,
      memberPin: 403,
      pin: 200,
      pinLimit: 400,
      firstOnBoard: true,
      unpinnedAfterPinned: true,
      firstOverall: "Dark mode",
      guidelines: 200,
      memberGuidelines: 403,
      boardGuidelines: "Be **kind**",
      archiveOff: 0,
      memberSettings: 403,
      settings: {
        autoArchiveDays: 30,
        reportNotify: true,
        recapEnabled: true,
        visitorGuide: false,
        onlineIndicators: true,
        lockClosedComments: false,
        postCooldownSeconds: 0,
        commentCooldownSeconds: 0,
      },
      lateReport: 201,
      unarchiveKept: 200,
      archived: 1,
      archivedTitles: ["Shipped thing"],
      publicHasDone: ["Fresh done", "Kept thing"],
      publicOnlyIgnored: ["Fresh done", "Kept thing"],
      staffOnly: ["Shipped thing"],
      counts: 2,
      detail: true,
      reopened: false,
      publicAssignee: true,
      staffAssignee: 1,
      trending: "Sixth",
      profile: {
        name: "jane",
        hidden: false,
        stats: { posts: 2, comments: 0, votesReceived: 6 },
        posts: 2,
        comments: 0,
        roles: 0,
        text: false,
      },
      ownerRoles: 1,
      hide: { id: 3, visible: false, bio: "", showOnline: false, onlineIndicators: true },
      hidden: { id: 3, name: "Quiet Person", hidden: true, online: false },
      missing: 404,
      notifications: 1,
    });
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
