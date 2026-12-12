import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only staff receive the markdown source of changelog updates",
  () =>
    withDatabase(`
    ${staffSession}
    await db.exec("UPDATE workspace SET changelog_enabled = 1");
    const created = await app.request("/api/changelog", {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "Dark mode", markdown: "Dark mode is **here**." }),
    });
    assert.equal(created.status, 201);
    const entry = await created.json();
    assert.equal(entry.markdown, "Dark mode is **here**.");

    const list = async (init) => (await (await app.request("/api/changelog", init)).json()).entries;
    const one = async (init) => (await app.request("/api/changelog/" + entry.id, init)).json();

    const guestList = await list();
    assert.equal(guestList.length, 1);
    assert.equal(guestList[0].markdown, null);
    assert.match(guestList[0].body, /<b>here<\\/b>/);
    assert.equal((await one()).markdown, null);

    assert.equal((await list({ headers }))[0].markdown, "Dark mode is **here**.");
    assert.equal((await one({ headers })).markdown, "Dark mode is **here**.");
  `),
  30000,
);
