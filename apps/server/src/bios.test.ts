import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const people = `
    import { sessionKey } from "./apps/server/src/secret";
    const person = async (name) => {
      const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name.toLowerCase() + "@example.test");
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
      return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
    };
    const saveBio = (who, bio) => app.request("/api/auth/me", {
      method: "PATCH", headers: who.headers, body: JSON.stringify({ bio }),
    });
    const profile = async (id, init) => (await app.request("/api/profiles/" + id, init)).json();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "people set a plain text bio that shows on their public profile",
  () =>
    withDatabase(`
    ${staffSession}
    ${people}
    const robin = await person("Robin");

    const saved = await saveBio(robin, "  Builds <b>things</b> in Stoke  \\r\\n\\r\\n\\r\\n\\r\\nLikes tea  \\n");
    assert.equal(saved.status, 200);
    const row = await db.query("SELECT bio FROM users WHERE id = ?").get(robin.id);
    assert.equal(row.bio, "Builds <b>things</b> in Stoke\\n\\nLikes tea");

    assert.equal((await profile(robin.id)).bio, "Builds <b>things</b> in Stoke\\n\\nLikes tea");
    const mine = await (await app.request("/api/profiles/me", { headers: robin.headers })).json();
    assert.equal(mine.bio, "Builds <b>things</b> in Stoke\\n\\nLikes tea");

    const renamed = await app.request("/api/auth/me", {
      method: "PATCH", headers: robin.headers, body: JSON.stringify({ name: "Robin B" }),
    });
    assert.equal(renamed.status, 200);
    assert.equal((await profile(robin.id)).bio, "Builds <b>things</b> in Stoke\\n\\nLikes tea");

    const long = await saveBio(robin, "a".repeat(191));
    assert.equal(long.status, 400);
    assert.equal((await long.json()).error, "Your bio is too long. Keep it to 190 characters or fewer.");
    assert.equal((await saveBio(robin, "a".repeat(190) + "\\n\\n\\n   ")).status, 200);
    assert.equal((await saveBio(robin, "a".repeat(5000))).status, 400);

    assert.equal((await saveBio(robin, "")).status, 200);
    assert.equal((await profile(robin.id)).bio, "");
    assert.equal((await saveBio({ headers: { "Content-Type": "application/json" } }, "Hi")).status, 401);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a hidden or suspended profile never returns its bio",
  () =>
    withDatabase(`
    ${staffSession}
    ${people}
    const quiet = await person("Quiet");
    await saveBio(quiet, "Secret bio text");

    await app.request("/api/profiles/me", {
      method: "PATCH", headers: quiet.headers, body: JSON.stringify({ visible: false }),
    });
    const guest = await app.request("/api/profiles/" + quiet.id);
    assert.equal(guest.status, 200);
    const guestText = await guest.text();
    assert.equal(JSON.parse(guestText).hidden, true);
    assert.equal(JSON.parse(guestText).bio, undefined);
    assert.equal(guestText.includes("Secret bio text"), false);
    const asStaff = await app.request("/api/profiles/" + quiet.id, { headers });
    assert.equal((await asStaff.text()).includes("Secret bio text"), false);

    await app.request("/api/profiles/me", {
      method: "PATCH", headers: quiet.headers, body: JSON.stringify({ visible: true }),
    });
    assert.equal((await profile(quiet.id)).bio, "Secret bio text");

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(quiet.id);
    const suspended = await (await app.request("/api/profiles/" + quiet.id)).text();
    assert.equal(suspended.includes("Secret bio text"), false);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only staff who manage users can clear a bio, and it is audited",
  () =>
    withDatabase(`
    ${staffSession}
    ${people}
    const robin = await person("Robin");
    const sky = await person("Sky");
    await saveBio(robin, "Rude words here");
    const clear = (id, init) => app.request("/api/settings/users/" + id + "/bio", { method: "DELETE", ...init });

    assert.equal((await clear(robin.id)).status, 401);
    assert.equal((await clear(robin.id, { headers: sky.headers })).status, 403);
    assert.equal((await profile(robin.id)).bio, "Rude words here");

    const users = await (await app.request("/api/settings/users", { headers })).json();
    assert.equal(users.users.find((u) => u.id === robin.id).bio, "Rude words here");

    const cleared = await clear(robin.id, { headers });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).user.bio, "");
    assert.equal((await profile(robin.id)).bio, "");
    const audit = await db.query("SELECT action, summary FROM audit_log WHERE action = 'user.bio_cleared'").all();
    assert.deepEqual(audit, [{ action: "user.bio_cleared", summary: "Cleared the bio of Robin" }]);

    assert.equal((await clear(999999, { headers })).status, 404);
    assert.equal((await clear("abc", { headers })).status, 400);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)("bios are kept in backups and restored", () =>
  withDatabase(`
    ${staffSession}
    ${people}
    import { exportBackup, restoreBackup } from "./apps/server/src/backup";
    const robin = await person("Robin");
    await saveBio(robin, "Line one\\nLine two");
    const { document } = await exportBackup(false);
    const exported = document.tables.users.find((u) => u.id === robin.id);
    assert.equal(exported.bio, "Line one\\nLine two");

    await db.query("UPDATE users SET bio = '' WHERE id = ?").run(robin.id);
    const staff = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    await restoreBackup(JSON.parse(JSON.stringify(document)), { userId: staff.id, replace: true });
    const restored = await db.query("SELECT bio FROM users WHERE name = 'Robin'").get();
    assert.equal(restored.bio, "Line one\\nLine two");
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a profile shows the title and bio from the staff page for staff only",
  () =>
    withDatabase(`
    ${staffSession}
    ${people}
    import { setStaffPageEnabled } from "./apps/server/src/workspace";
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    await db.query("UPDATE users SET bio = 'Own bio' WHERE id = ?").run(owner.id);
    assert.equal((await profile(owner.id)).title, "");
    assert.equal((await profile(owner.id)).bio, "Own bio");

    await db.query("INSERT INTO staff_page_entries (user_id, title, bio) VALUES (?, 'Founder', 'Staff page bio')").run(owner.id);
    const draft = await profile(owner.id);
    assert.equal(draft.title, "");
    assert.equal(draft.staffBio, "");

    await setStaffPageEnabled(true);
    const shown = await profile(owner.id);
    assert.equal(shown.title, "Founder");
    assert.equal(shown.bio, "Own bio");
    assert.equal(shown.staffBio, "Staff page bio");

    await setStaffPageEnabled(false);
    assert.equal((await profile(owner.id)).title, "");
    assert.equal((await profile(owner.id)).staffBio, "");
    await setStaffPageEnabled(true);

    await db.query("UPDATE staff_page_entries SET bio = '' WHERE user_id = ?").run(owner.id);
    const fallback = await profile(owner.id);
    assert.equal(fallback.title, "Founder");
    assert.equal(fallback.bio, "Own bio");
    assert.equal(fallback.staffBio, "");

    const robin = await person("Robin");
    await db.query("INSERT INTO staff_page_entries (user_id, title, bio) VALUES (?, 'Not staff', 'Hidden')").run(robin.id);
    const plain = await profile(robin.id);
    assert.equal(plain.title, "");
    assert.equal(plain.staffBio, "");
  `),
  30000,
);
