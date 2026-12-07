import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "two-factor sign-in, replay protection, recovery codes, step-up and staff requirement",
  () =>
    withDatabase(
      staffSession +
        `
    import { staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    import { totpCode } from "./apps/server/src/totp";
    const json = { "Content-Type": "application/json" };
    const cookieOf = (res) => res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).filter((v) => !v.endsWith("=")).join("; ");
    const post = (path, h, body) => app.request(path, { method: "POST", headers: h, body: JSON.stringify(body ?? {}) });

    const totp = await (await post("/api/auth/two-factor/setup", headers)).json();
    assert.match(totp.uri, /^otpauth:\\/\\/totp\\//);
    assert.equal((await post("/api/auth/two-factor/enable", headers, { code: "000000" })).status, 400);
    const firstCode = await totpCode(totp.secret);
    const enabled = await post("/api/auth/two-factor/enable", headers, { code: firstCode });
    assert.equal(enabled.status, 200);
    const { recoveryCodes } = await enabled.json();
    assert.equal(recoveryCodes.length, 10);
    const stored = await db.query("SELECT code_hash FROM recovery_codes LIMIT 1").get();
    assert.ok(!recoveryCodes.includes(stored.code_hash));

    const login = await post("/api/auth/login", json, { email: "staff@example.test", password });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).twoFactor, true);
    const pending = { ...json, Cookie: cookieOf(login) };
    assert.ok(!pending.Cookie.includes("sid="));
    assert.equal((await post("/api/auth/login/two-factor", pending, { code: firstCode })).status, 401);
    const next = await totpCode(totp.secret, Date.now() + 30_000);
    const verified = await post("/api/auth/login/two-factor", pending, { code: next });
    assert.equal(verified.status, 200);
    assert.ok(cookieOf(verified).includes("sid="));
    assert.equal((await post("/api/auth/login/two-factor", pending, { code: recoveryCodes[0] })).status, 410);

    const again = await post("/api/auth/login", json, { email: "staff@example.test", password });
    const pending2 = { ...json, Cookie: cookieOf(again) };
    assert.equal((await post("/api/auth/login/two-factor", pending2, { code: recoveryCodes[0].toLowerCase() })).status, 200);
    const again2 = await post("/api/auth/login", json, { email: "staff@example.test", password });
    const pending3 = { ...json, Cookie: cookieOf(again2) };
    assert.equal((await post("/api/auth/login/two-factor", pending3, { code: recoveryCodes[0] })).status, 401);

    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const oldToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at) VALUES (?,?,?,0)")
      .run(sessionKey(oldToken), owner.id, Math.floor(Date.now()/1000) + 3600);
    const stale = { ...json, Cookie: "sid=" + oldToken };
    const hash = await Bun.password.hash("member-password");
    const member = await db.query("INSERT INTO users (name,email,password_hash) VALUES ('M','m@example.test',?) RETURNING id").get(hash);
    await setUserRoles(member.id, []);
    const staffId = await staffRoleId();
    const change = () => app.request("/api/settings/users/" + member.id, {
      method: "PATCH", headers: stale, body: JSON.stringify({ roleIds: [staffId] })
    });
    const blocked = await change();
    assert.equal(blocked.status, 403);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.code, "confirm_required");
    assert.equal(blockedBody.method, "code");
    assert.equal((await post("/api/auth/confirm", stale, { code: "123456" })).status, 400);
    assert.equal((await post("/api/auth/confirm", stale, { code: recoveryCodes[1] })).status, 200);
    assert.equal((await change()).status, 200);

    const memberLogin = await post("/api/auth/login", json, { email: "m@example.test", password: "member-password" });
    assert.equal((await memberLogin.json()).twoFactor, false);
    const memberHeaders = { ...json, Cookie: cookieOf(memberLogin) };
    await db.exec("UPDATE workspace SET require_two_factor_staff = 1");
    const me = await (await app.request("/api/auth/me", { headers: memberHeaders })).json();
    assert.equal(me.user.twoFactorRequired, true);
    assert.equal(me.user.staff, false);
    assert.equal((await app.request("/api/settings", { headers: memberHeaders })).status, 403);
    const ownerMe = await (await app.request("/api/auth/me", { headers: stale })).json();
    assert.equal(ownerMe.user.staff, true);
    assert.equal((await post("/api/auth/two-factor/disable", stale, { code: recoveryCodes[2] })).status, 400);
    await db.exec("UPDATE workspace SET require_two_factor_staff = 0");

    const board = await post("/api/boards", stale, { name: "Temp board" });
    const slug = (await board.json()).slug;
    await db.exec("UPDATE sessions SET confirmed_at = 0");
    const del = () => app.request("/api/boards/" + slug, { method: "DELETE", headers: stale });
    assert.equal((await del()).status, 403);
    assert.equal((await post("/api/auth/confirm", stale, { code: recoveryCodes[3] })).status, 200);
    assert.equal((await del()).status, 200);

    assert.equal((await post("/api/auth/two-factor/disable", stale, { code: recoveryCodes[4] })).status, 200);
    const plain = await post("/api/auth/login", json, { email: "staff@example.test", password });
    assert.equal((await plain.json()).twoFactor, false);
  `,
    ),
);
