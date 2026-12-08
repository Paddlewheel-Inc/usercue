import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owners set the Not found and failed page text, and everyone can read it",
  () =>
    withDatabase(
      staffSession +
        `
    const me = async (init) => (await (await app.request("/api/auth/me", init)).json()).errorPages;
    const empty = {
      notFound: { enabled: false, title: "", message: "" },
      error: { title: "", message: "" },
    };
    assert.deepEqual(await me(), empty);

    const put = (body, init = { headers }) =>
      app.request("/api/customize/error-pages", { method: "PUT", ...init, body: JSON.stringify(body) });

    const saved = await put({
      notFound: { enabled: true, title: "  Lost? ", message: "Try the search box.\\nOr ask us." },
      error: { title: "Something broke", message: "" },
    });
    assert.equal(saved.status, 200);
    const expected = {
      notFound: { enabled: true, title: "Lost?", message: "Try the search box.\\nOr ask us." },
      error: { title: "Something broke", message: "" },
    };
    assert.deepEqual(await saved.json(), expected);
    assert.deepEqual(await me(), expected);
    assert.deepEqual(await (await app.request("/api/customize/error-pages")).json(), expected);

    const tooLong = await put({ ...expected, error: { title: "x".repeat(81), message: "" } });
    assert.equal(tooLong.status, 400);

    const guest = await put(empty, { headers: { "Content-Type": "application/json" } });
    assert.equal(guest.status, 401);
    assert.deepEqual(await me(), expected);

    const audit = await db.query("SELECT summary FROM audit_log ORDER BY id DESC LIMIT 1").get();
    assert.equal(audit.summary, "Changed the error pages");
  `,
    ),
  30000,
);
