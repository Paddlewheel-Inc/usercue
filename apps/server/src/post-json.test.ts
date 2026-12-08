import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("serves /post/:id.json like the post api", () =>
  withDatabase(
    staffSession +
      `
  const create = async (body) => {
    const res = await app.request("/api/posts", { method: "POST", headers, body: JSON.stringify(body) });
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()).id;
  };
  const open = await create({ title: "Dark mode", body: "<p>Please</p>", board: "feature-requests" });
  const hidden = await create({ title: "Secret", body: "", board: "feature-requests", visibility: "staff" });

  const page = await app.request("/post/" + open + ".json");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /application\\/json/);
  const api = await app.request("/api/posts/" + open);
  assert.deepEqual(await page.json(), await api.json());

  assert.equal((await app.request("/post/" + hidden + ".json")).status, 404);
  const staff = await app.request("/post/" + hidden + ".json", { headers });
  assert.equal(staff.status, 200);
  assert.equal((await staff.json()).title, "Secret");
  assert.equal((await app.request("/post/999999.json")).status, 404);
`,
  ),
);
