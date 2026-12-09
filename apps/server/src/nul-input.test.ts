import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a NUL character in a request is refused with a 400, not a server error",
  () =>
    withDatabase(
      staffSession +
        `
    const expectRefusal = async response => {
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.deepEqual(Object.keys(body), ["error"]);
      assert.match(body.error, /NUL character/);
    };
    await expectRefusal(await app.request("/api/posts?q=%00"));
    await expectRefusal(await app.request("/api/posts?author=a%00b"));
    await expectRefusal(await app.request("/api/posts", {
      method: "POST", headers,
      body: JSON.stringify({ board: "feature-requests", title: "Broken\\u0000title" }),
    }));
    const posts = await db.query("SELECT COUNT(*)::int AS n FROM posts").get();
    assert.equal(posts.n, 0);
    assert.equal((await app.request("/api/posts?q=fine")).status, 200);
  `,
    ),
);
