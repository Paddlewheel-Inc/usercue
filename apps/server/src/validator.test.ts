import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "validation failures return one plain error and never echo the input",
  () =>
    withDatabase(`
    import { app } from "./apps/server/src/app";
    const setup = body => app.request("/api/auth/setup", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const expectError = async (response, message) => {
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.deepEqual(body, { error: message });
    };
    const valid = { name: "Owner", email: "owner@example.test", password: "a-secret-password" };

    await expectError(
      await setup({ ...valid, name: "n".repeat(61) }),
      "Name is too long. Use at most 60 characters.",
    );
    await expectError(
      await setup({ ...valid, password: "short" }),
      "Password is too short. Use at least 8 characters.",
    );
    await expectError(await setup({ ...valid, email: "not-an-email" }), "Enter a valid email address.");
    await expectError(await setup({ email: valid.email, password: valid.password }), "Name is missing or not valid.");
    await expectError(await setup({ ...valid, name: 42 }), "Name is missing or not valid.");

    const leaked = await setup({ ...valid, email: "nope", password: "hunter2-secret-value" });
    assert.equal(leaked.status, 400);
    assert.doesNotMatch(await leaked.text(), /hunter2-secret-value/);

    await expectError(await app.request("/api/posts?createdAfter=yesterday"), "Use a valid date");
    await expectError(await app.request("/api/posts?q=" + "q".repeat(101)), "Search is too long. Use at most 100 characters.");
    await expectError(await app.request("/api/posts?sort=sideways"), "Sort is missing or not valid.");
    await expectError(await app.request("/api/posts?limit=500"), "Limit is too high. Use at most 100.");
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "post list filters refuse ids larger than the database can store",
  () =>
    withDatabase(
      staffSession +
        `
    const list = async query => {
      const response = await app.request("/api/posts?" + query, { headers });
      return [response.status, await response.json()];
    };
    assert.deepEqual(await list("author=2147483648"), [400, { error: "Author ID is too high. Use at most 2147483647." }]);
    assert.deepEqual(await list("assignee=2147483648"), [400, { error: "Assignee is too high. Use at most 2147483647." }]);
    assert.deepEqual(await list("tag=1,2147483648"), [400, { error: "Use tag IDs from 1 to 2147483647." }]);
    assert.deepEqual(await list("author=2147483647"), [200, []]);
    assert.deepEqual(await list("assignee=2147483647"), [200, []]);
    assert.deepEqual(await list("tag=2147483647"), [200, []]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "board slugs and status IDs in requests have a length limit",
  () =>
    withDatabase(
      staffSession +
        `
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const long = "x".repeat(81);
    const expectError = async (response, message) => {
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: message });
    };
    const send = (method, path, body) => app.request(path, { method, headers, body: JSON.stringify(body) });
    await expectError(await app.request("/api/posts?board=" + long, { headers }), "Board is too long. Use at most 80 characters.");
    await expectError(await send("POST", "/api/posts", { board: long, title: "Dark mode" }), "Board is too long. Use at most 80 characters.");
    await expectError(await send("POST", "/api/boards/ideas/wipe", { confirm: long }), "Confirm is too long. Use at most 80 characters.");
    await expectError(
      await send("PATCH", "/api/workflow/" + long, { name: "Open", icon: "default", color: "#a8a29e" }),
      "ID is too long. Use at most 80 characters.",
    );
    const open = await send("PATCH", "/api/workflow/open", { name: "Open", icon: "default", color: "#a8a29e" });
    assert.equal(open.status, 200);
  `,
    ),
);
