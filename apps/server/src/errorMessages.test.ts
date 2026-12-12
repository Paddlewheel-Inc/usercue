import { expect, test } from "bun:test";
import { Hono } from "hono";
import { staffSession, withDatabase } from "../test/database";
import { type AppEnv, rateLimit } from "./middleware";

test("a rate limit says how long to wait", async () => {
  const limited = new Hono<AppEnv>().get("/", rateLimit(1, 60), (c) => c.text("ok"));
  expect((await limited.request("/")).status).toBe(200);
  const refused = await limited.request("/");
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({
    error: "Too many requests. Wait a minute, then try again.",
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "server and form errors tell people what to do next",
  () =>
    withDatabase(
      staffSession +
        `
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,'Dark mode','Sam') RETURNING id").get(board.id);
    const guest = { "Content-Type": "application/json", Cookie: "vid=visitor-aaaaaaaaaaaaaaaa" };
    const send = async (path, body, sender = headers, method = "POST") => {
      const response = await app.request(path, { method, headers: sender, body: JSON.stringify(body) });
      return [response.status, await response.json()];
    };

    assert.deepEqual(await send("/api/posts", { board: "ideas", title: "Idea" }, guest), [400, { error: "Enter your name." }]);
    assert.deepEqual(await send("/api/posts/" + post.id + "/comments", { body: "<p>Hi</p>" }, guest), [400, { error: "Enter your name." }]);
    assert.deepEqual(await send("/api/posts/" + post.id + "/comments", { body: "<p> </p>" }), [400, { error: "Write something in the comment first." }]);
    const comment = await send("/api/posts/" + post.id + "/comments", { body: "<p>Hi</p>" });
    assert.equal(comment[0], 201);
    assert.deepEqual(
      await send("/api/posts/" + post.id + "/comments/" + comment[1].id, { body: "<p></p>" }, headers, "PATCH"),
      [400, { error: "Write something in the comment first." }],
    );
    assert.deepEqual(await send("/api/settings", { inboundEnabled: true }, headers, "PATCH"), [400, { error: "Add a Postbound API key in Settings, Notifications first." }]);
    const { env } = await import("./apps/server/src/env");
    env.postboundApiKey = "fixture";
    assert.deepEqual(await send("/api/settings", { inboundEnabled: true }, headers, "PATCH"), [400, { error: "Add a Postbound from address in Settings, Notifications first." }]);

    await db.exec(\`
      CREATE FUNCTION refuse_post() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'post storage is broken'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_post BEFORE INSERT ON posts FOR EACH ROW EXECUTE FUNCTION refuse_post();
    \`);
    console.error = () => {};
    assert.deepEqual(await send("/api/posts", { board: "ideas", title: "Idea" }), [500, { error: "Something went wrong on the server. Try again in a moment." }]);
  `,
    ),
);
