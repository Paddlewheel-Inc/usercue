import { expect, test } from "bun:test";
import { captchaAsksSignedIn } from "@usercue/shared";
import { staffSession, withDatabase } from "../test/database";

test("only sign-in and setup ask signed-in people for a captcha", () => {
  expect(captchaAsksSignedIn("posts")).toBe(false);
  expect(captchaAsksSignedIn("comments")).toBe(false);
  expect(captchaAsksSignedIn("login")).toBe(true);
  expect(captchaAsksSignedIn("setup")).toBe(true);
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "signed-in people post, comment and report without a captcha while guests still need one",
  () =>
    withDatabase(
      staffSession +
        `
    import { sessionKey } from "./apps/server/src/secret";
    const send = async (method, path, h, body) => {
      const res = await app.request(path, { method, headers: h, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get("Member", "member@example.test");
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
      .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
    const member = { Cookie: "sid=" + token + "; vid=visitormemberabcdefgh", "Content-Type": "application/json" };
    const guest = { Cookie: "vid=visitorguestabcdefghij", "Content-Type": "application/json" };

    await db.exec("UPDATE workspace SET captcha_provider = 'altcha', captcha_posts = 1, captcha_comments = 1");

    const created = await send("POST", "/api/posts", member, { board: "feature-requests", title: "Dark mode" });
    assert.equal(created.status, 201);
    const post = created.body.id;
    const comment = await send("POST", "/api/posts/" + post + "/comments", member, { body: "<p>Yes please</p>" });
    assert.equal(comment.status, 201);
    assert.equal((await send("PATCH", "/api/posts/" + post, member, { body: "<p>Edited</p>" })).status, 200);
    assert.equal((await send("POST", "/api/reports", headers, { postId: post, reason: "spam" })).status, 201);

    const guestPost = await send("POST", "/api/posts", guest, { board: "feature-requests", title: "Guest", name: "Guest" });
    assert.equal(guestPost.status, 400);
    const guestComment = await send("POST", "/api/posts/" + post + "/comments", guest, { body: "<p>Hi</p>", name: "Guest" });
    assert.equal(guestComment.status, 400);
    assert.match(guestComment.body.error, /captcha/i);
    assert.equal((await send("POST", "/api/reports", guest, { postId: post, reason: "spam" })).status, 400);

    await db.exec("UPDATE workspace SET captcha_login = 1");
    const login = await send("POST", "/api/auth/login", { "Content-Type": "application/json" }, { email: "staff@example.test", password });
    assert.equal(login.status, 400);
  `,
    ),
  60000,
);
