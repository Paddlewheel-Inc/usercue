import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the team posts, pins, edits, and deletes notes on the dashboard board",
  () =>
    withDatabase(`
    ${staffSession}
    import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const createAccount = async (name, roleId) => {
      const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name.toLowerCase() + "@example.test");
      await setUserRoles(user.id, [roleId]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
      return { Cookie: "sid=" + token, "Content-Type": "application/json" };
    };
    const triage = await db.query("INSERT INTO roles (name, permissions) VALUES ('Triage', ?) RETURNING id").get(JSON.stringify(["dashboard"]));
    const kit = await createAccount("Kit", triage.id);
    const member = await createAccount("Member", await memberRoleId());
    const call = async (who, method, path, body) => {
      const res = await app.request("/api/team-board" + path, { method, headers: who, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };

    assert.equal((await call(member, "GET", "")).status, 403);
    assert.equal((await call({}, "GET", "")).status, 401);
    const empty = await call(kit, "GET", "");
    assert.deepEqual(empty.json, { canModerate: false, notes: [] });

    const posted = await call(kit, "POST", "", { body: "  Release freeze on Friday.\\nSee https://example.test/plan  " });
    assert.equal(posted.status, 201);
    const note = posted.json.notes[0];
    assert.equal(note.body, "Release freeze on Friday.\\nSee https://example.test/plan");
    assert.equal(note.authorName, "Kit");
    assert.equal(note.own, true);
    assert.equal((await call(kit, "POST", "", { body: "   " })).status, 400);
    await call(headers, "POST", "", { body: "Standup moved to 10:00" });

    const pinned = await call(kit, "PATCH", "/" + note.id, { pinned: true });
    assert.deepEqual(pinned.json.notes.map((n) => [n.body.slice(0, 7), n.pinned]), [["Release", true], ["Standup", false]]);
    const staffView = await call(headers, "GET", "");
    assert.equal(staffView.json.canModerate, true);
    assert.equal(staffView.json.notes[0].own, false);

    assert.equal((await call(headers, "PATCH", "/" + note.id, { body: "Hijacked" })).status, 403);
    const edited = await call(kit, "PATCH", "/" + note.id, { body: "Freeze moved to Monday." });
    assert.equal(edited.json.notes[0].body, "Freeze moved to Monday.");
    assert.equal(typeof edited.json.notes[0].editedAt, "number");

    for (let i = 0; i < 4; i++) {
      const extra = await call(headers, "POST", "", { body: "Pin " + i });
      await call(headers, "PATCH", "/" + extra.json.notes.find((n) => n.body === "Pin " + i).id, { pinned: true });
    }
    const sixth = (await call(headers, "GET", "")).json.notes.find((n) => n.body.startsWith("Standup"));
    const full = await call(headers, "PATCH", "/" + sixth.id, { pinned: true });
    assert.equal(full.status, 400);
    assert.match(full.json.error, /Up to 5/);

    assert.equal((await call(kit, "DELETE", "/" + sixth.id)).status, 403);
    assert.equal((await call(headers, "DELETE", "/" + note.id)).status, 200);
    assert.equal((await call(kit, "DELETE", "/99999")).status, 404);
    const audit = await db.query("SELECT summary FROM audit_log WHERE action = 'team_board.deleted'").all();
    assert.equal(audit.length, 1);
  `),
  30000,
);
