import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a NUL character in a request is refused with a 400 and a logged warning, not a server error",
  () =>
    withDatabase(
      staffSession +
        `
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    const expectRefusal = async response => {
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.deepEqual(Object.keys(body), ["error"]);
      assert.match(body.error, /character that can't be saved/);
      assert.match(warnings.pop() ?? "", /^\\w+ \\/api\\/posts refused text the database can't store: \\S/);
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
    assert.deepEqual(warnings, []);
  `,
    ),
);
