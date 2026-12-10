import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("staff set a post's link preview", () =>
  withDatabase(`
    ${staffSession}
    import { db } from "./apps/server/src/db";
    import { ogPost, postMeta } from "./apps/server/src/og";

    const { id: board } = await db.query(
      "INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id",
    ).get();
    const { id } = await db.query(
      "INSERT INTO posts (board_id, title, body, author_name) VALUES (?, 'Dark mode', '', 'A') RETURNING id",
    ).get(board);
    const path = "/api/posts/" + id + "/link-preview";
    const put = (body, head = headers) =>
      app.request(path, { method: "PUT", headers: head, body: JSON.stringify(body) });

    const guest = await put({ title: "x", image: "" }, { "Content-Type": "application/json" });
    assert.equal(guest.status, 401);
    assert.equal((await put({ title: "x", image: "https://example.test/a.png" })).status, 400);
    assert.equal((await put({ title: "Night theme", image: "/api/uploads/abc123.png" })).status, 200);

    const meta = postMeta("https://example.test", await ogPost.get(id), { name: "Acme" });
    assert.equal(meta.title, "Night theme · Acme");
    assert.equal(meta.image, "https://example.test/api/uploads/abc123.png");
  `),
);
