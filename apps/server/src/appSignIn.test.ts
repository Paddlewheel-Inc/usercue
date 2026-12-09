import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const setup = `
  import { signAppToken } from "./apps/server/src/appToken";
  import { memberRoleId, staffRoleId } from "./apps/server/src/roles";
  const now = () => Math.floor(Date.now() / 1000);
  let counter = 0;
  const claims = (extra = {}) => ({
    sub: "app-user-" + (++counter), name: "App Person", iat: now(), exp: now() + 300,
    jti: crypto.randomUUID(), ...extra,
  });
  const cookieOf = (res) => res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
  const sso = (token, mode = "cookie", cookie, extra = {}) =>
    app.request("/api/auth/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify({ token, mode, ...extra }),
    });
  const me = async (init) => (await (await app.request("/api/auth/me", init)).json()).user;
  const linkOf = async (sub) =>
    (await db.query("SELECT user_id FROM oauth_accounts WHERE provider = 'app' AND subject = ?").get(sub))?.user_id ?? null;
  const addUser = async (email, roleId, password = "") => {
    const hash = password ? await Bun.password.hash(password) : "";
    const row = await db.query("INSERT INTO users (email, name, password_hash, role_id) VALUES (?, ?, ?, ?) RETURNING id")
      .get(email, email.split("@")[0], hash, roleId);
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(row.id, roleId);
    return row.id;
  };
`;

const enable = `
  const made = await app.request("/api/settings/app-sign-in/secret", { method: "POST", headers });
  assert.equal(made.status, 200, await made.clone().text());
  const { secret } = await made.json();
  assert.match(secret, /^ucapp_/);
  const turnOn = async (trustEmails = false) => {
    const res = await app.request("/api/settings/app-sign-in", { method: "PUT", headers,
      body: JSON.stringify({ enabled: true, trustEmails }) });
    assert.equal(res.status, 200, await res.clone().text());
  };
  await turnOn();
  const sign = (extra, alg) => signAppToken(claims(extra), secret, alg);
`;

const dbTest = test.skipIf(!process.env.TEST_DATABASE_URL);

dbTest("the feature is off until an owner turns it on", () =>
  withDatabase(
    staffSession +
      setup +
      `
    const early = await sso(signAppToken(claims(), "anything"));
    assert.equal(early.status, 404);
    const settings = await (await app.request("/api/settings/app-sign-in", { headers })).json();
    assert.equal(settings.enabled, false);
    assert.equal(settings.hasSecret, false);
    const refused = await app.request("/api/settings/app-sign-in", { method: "PUT", headers,
      body: JSON.stringify({ enabled: true, trustEmails: false }) });
    assert.equal(refused.status, 400);
    const guest = await app.request("/api/settings/app-sign-in");
    assert.equal(guest.status, 401);
    ${enable}
    const revealed = await app.request("/api/settings/app-sign-in/secret/reveal", { method: "POST", headers });
    assert.equal((await revealed.json()).secret, secret);
    const after = await (await app.request("/api/settings/app-sign-in", { headers })).json();
    assert.equal(JSON.stringify(after).includes(secret), false);
    const stored = await db.query("SELECT secret_cipher FROM app_sign_in WHERE id = 1").get();
    assert.equal(stored.secret_cipher.includes(secret), false);
    await app.request("/api/settings/app-sign-in", { method: "PUT", headers,
      body: JSON.stringify({ enabled: false, trustEmails: false }) });
    const off = await sso(sign());
    assert.equal(off.status, 404);
    const audit = await db.query("SELECT action FROM audit_log WHERE action = 'settings.app_sign_in'").all();
    assert.ok(audit.length >= 3);
  `,
  ),
);

dbTest("a valid token creates a member account and signs in, once", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const token = sign({ sub: "acme-42", email: "New@Example.test", name: "New Person",
      avatarUrl: "https://cdn.example.test/new.png", aud: "http://localhost" });
    const res = await sso(token);
    assert.equal(res.status, 200, await res.clone().text());
    const body = await res.json();
    assert.equal(body.created, true);
    assert.equal(body.embedSession, null);
    const appCookie = cookieOf(res);
    const user = await me({ headers: { Cookie: appCookie } });
    assert.equal(user.name, "New Person");
    assert.equal(user.email, "new@example.test");
    assert.equal(user.staff, false);
    assert.deepEqual(user.permissions, []);
    assert.equal(user.hasPassword, false);
    assert.equal(user.avatarUrl, "https://cdn.example.test/new.png");
    assert.equal(await linkOf("acme-42"), user.id);
    const roles = await db.query("SELECT role_id FROM user_roles WHERE user_id = ?").all(user.id);
    assert.deepEqual(roles.map((r) => r.role_id), [await memberRoleId()]);

    const reused = await sso(token);
    assert.equal(reused.status, 401);
    assert.equal((await reused.json()).code, "reused");

    const again = await sso(sign({ sub: "acme-42", name: "Renamed Person" }));
    assert.equal(again.status, 200);
    assert.equal((await again.json()).created, false);
    assert.equal((await me({ headers: { Cookie: cookieOf(again) } })).name, "Renamed Person");

    const actions = (await db.query("SELECT action FROM audit_log ORDER BY id").all()).map((r) => r.action);
    assert.ok(actions.includes("user.app_created"));
    assert.ok(actions.includes("user.app_signed_in"));
    const leaked = await db.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE summary LIKE ?").get("%" + token.slice(-20) + "%");
    assert.equal(leaked.n, 0);
  `,
  ),
);

dbTest("bad tokens and bad redirects are refused", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const code = async (token) => (await (await sso(token)).json()).code;
    const good = sign();
    const [h, p, s] = good.split(".");
    assert.equal(await code(h + "." + p + "." + (s.startsWith("A") ? "B" : "A") + s.slice(1)), "signature");
    assert.equal(await code(signAppToken(claims(), "wrong-secret")), "signature");
    assert.equal(await code(sign({}, "HS512")), "algorithm");
    const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    assert.equal(await code(none + "." + p + "."), "malformed");
    assert.equal(await code(sign({ iat: now() - 400, exp: now() - 100 })), "expired");
    assert.equal(await code(sign({ exp: now() + 660 })), "lifetime");
    assert.equal(await code(sign({ sub: undefined })), "claims");
    assert.equal(await code(sign({ name: undefined })), "claims");
    assert.equal(await code(sign({ jti: undefined })), "claims");
    assert.equal(await code(sign({ iat: undefined })), "claims");
    assert.equal(await code(sign({ aud: "https://elsewhere.test" })), "audience");
    assert.equal(await code(sign({ avatarUrl: "http://insecure.test/a.png" })), "claims");
    const users = await db.query("SELECT COUNT(*)::int AS n FROM users").get();
    assert.equal(users.n, 1);

    for (const next of ["//evil.test", "https://evil.test", "/\\\\evil.test", "javascript:alert(1)"]) {
      const token = sign();
      const res = await app.request("/sso?token=" + token + "&next=" + encodeURIComponent(next));
      assert.equal(res.status, 400, next);
      const retry = await sso(token);
      assert.equal(retry.status, 200, "a refused redirect does not use up the token");
    }
    const json = await sso(sign(), "cookie", undefined, { next: "//evil.test" });
    assert.equal(json.status, 400);

    const ok = await app.request("/sso?token=" + sign({ sub: "redirect-person" }) + "&next=" + encodeURIComponent("/board/ideas?x=1"));
    assert.equal(ok.status, 302);
    assert.equal(ok.headers.get("location"), "/board/ideas?x=1");
    assert.ok(cookieOf(ok).includes("sid="));
    const expired = await app.request("/sso?token=" + sign({ iat: now() - 400, exp: now() - 100 }));
    assert.equal(expired.status, 302);
    assert.ok(expired.headers.get("location").startsWith("/login?error="));
    assert.equal(cookieOf(expired).includes("sid="), false);
  `,
  ),
);

dbTest("existing accounts are never taken over by email alone", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const memberId = await addUser("member@example.test", await memberRoleId(), "member-password-1");
    const staffId = await addUser("helper@example.test", await staffRoleId());

    const first = await sso(sign({ sub: "m-1", email: "member@example.test" }));
    assert.equal(first.status, 409);
    const refused = await first.json();
    assert.equal(refused.code, "sign_in_first");
    assert.ok(refused.linkUrl.startsWith("/sso/link?ticket="));
    assert.equal(cookieOf(first).includes("sid="), false);
    assert.equal(await linkOf("m-1"), null);

    await turnOn(true);
    const trusted = await sso(sign({ sub: "m-1", email: "member@example.test" }));
    assert.equal(trusted.status, 200, await trusted.clone().text());
    assert.equal(await linkOf("m-1"), memberId);
    assert.equal((await me({ headers: { Cookie: cookieOf(trusted) } })).id, memberId);

    const helper = await sso(sign({ sub: "s-1", email: "helper@example.test" }));
    assert.equal(helper.status, 409);
    assert.equal(await linkOf("s-1"), null);
    const owner = await sso(sign({ sub: "o-1", email: "staff@example.test" }));
    assert.equal(owner.status, 409);
    assert.equal(await linkOf("o-1"), null);

    await db.query("UPDATE users SET totp_enabled = 1 WHERE id = ?").run(memberId);
    await db.query("DELETE FROM oauth_accounts WHERE provider = 'app'").run();
    const twoFactor = await sso(sign({ sub: "m-2", email: "member@example.test" }));
    assert.equal(twoFactor.status, 409);
    assert.equal(await linkOf("m-2"), null);
  `,
  ),
);

dbTest(
  "signing in to the existing account links it, and team accounts never sign in this way",
  () =>
    withDatabase(
      staffSession +
        setup +
        enable +
        `
    const memberId = await addUser("member@example.test", await memberRoleId(), "member-password-1");

    const pending = await app.request("/sso?token=" + sign({ sub: "m-1", email: "member@example.test" }));
    assert.equal(pending.status, 302);
    assert.ok(pending.headers.get("location").startsWith("/login?error="));
    const held = cookieOf(pending);
    assert.ok(held.includes("app_link="));
    assert.equal(await linkOf("m-1"), null);
    const login = await app.request("/api/auth/login", { method: "POST",
      headers: { "Content-Type": "application/json", Cookie: held },
      body: JSON.stringify({ email: "member@example.test", password: "member-password-1" }) });
    assert.equal(login.status, 200, await login.clone().text());
    assert.equal(await linkOf("m-1"), memberId);
    const back = await sso(sign({ sub: "m-1", email: "member@example.test" }));
    assert.equal(back.status, 200);

    const ownerToken = sign({ sub: "o-1", email: "staff@example.test" });
    const anonymousOwner = await sso(ownerToken);
    assert.equal(anonymousOwner.status, 409);
    const signedIn = await sso(sign({ sub: "o-1", email: "staff@example.test" }), "cookie", headers.Cookie);
    assert.equal(signedIn.status, 200, await signedIn.clone().text());
    assert.notEqual(await linkOf("o-1"), null);
    assert.equal(cookieOf(signedIn).includes("sid="), false);
    const ownerAgain = await sso(sign({ sub: "o-1" }));
    assert.equal(ownerAgain.status, 403);
    assert.equal((await ownerAgain.json()).code, "team_account");
    const ownerEmbed = await sso(sign({ sub: "o-1" }), "embed");
    assert.equal(ownerEmbed.status, 403);

    const swap = await sso(sign({ sub: "someone-else" }), "cookie", headers.Cookie);
    assert.equal(swap.status, 409);
    assert.equal((await swap.json()).code, "signed_in_team");
    assert.equal(await linkOf("someone-else"), null);
    assert.equal((await me({ headers })).staff, true);
  `,
    ),
);

dbTest("suspension, promotion and the embed session", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const embed = await sso(sign({ sub: "e-1", name: "Widget Person" }), "embed");
    assert.equal(embed.status, 200, await embed.clone().text());
    const { embedSession } = await embed.json();
    assert.match(embedSession, /^[A-Za-z0-9_-]{40,64}$/);
    assert.equal(cookieOf(embed).includes("sid="), false);
    const viaHeader = await me({ headers: { "x-embed-session": embedSession, "x-visitor-id": "visitor-aaaaaaaaaaaa" } });
    assert.equal(viaHeader.name, "Widget Person");
    const viaCookie = await me({ headers: { Cookie: "sid=" + embedSession } });
    assert.equal(viaCookie, null);

    const cookieRes = await sso(sign({ sub: "e-1" }));
    const appCookie = cookieOf(cookieRes);
    const id = (await me({ headers: { Cookie: appCookie } })).id;
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(id, await staffRoleId());
    const promoted = await me({ headers: { Cookie: appCookie } });
    assert.equal(promoted.staff, false);
    assert.deepEqual(promoted.permissions, []);
    const promotedEmbed = await me({ headers: { "x-embed-session": embedSession } });
    assert.equal(promotedEmbed.staff, false);
    await db.query("DELETE FROM user_roles WHERE user_id = ? AND role_id = ?").run(id, await staffRoleId());

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(id);
    const suspended = await sso(sign({ sub: "e-1" }));
    assert.equal(suspended.status, 403);
    assert.equal((await suspended.json()).code, "suspended");
    assert.equal(cookieOf(suspended).includes("sid="), false);
    const suspendedEmbed = await sso(sign({ sub: "e-1" }), "embed");
    assert.equal(suspendedEmbed.status, 403);
  `,
  ),
);

dbTest("people can see and remove the app link from their account", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const res = await sso(sign({ sub: "acct-1" }));
    const own = { Cookie: cookieOf(res), "Content-Type": "application/json" };
    const links = await (await app.request("/api/auth/links", { headers: own })).json();
    assert.deepEqual(links.accounts, [{ id: "app", label: "Your app" }]);
    const blocked = await app.request("/api/auth/links/app", { method: "DELETE", headers: own });
    assert.equal(blocked.status, 400);
    const id = (await me({ headers: own })).id;
    await db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await Bun.password.hash("a-password-1"), id);
    const removed = await app.request("/api/auth/links/app", { method: "DELETE", headers: own });
    assert.equal(removed.status, 200);
    assert.equal(await linkOf("acct-1"), null);
  `,
  ),
);

dbTest("the widget's link button links only the matching signed-in account", () =>
  withDatabase(
    staffSession +
      setup +
      enable +
      `
    const memberId = await addUser("member@example.test", await memberRoleId(), "member-password-1");
    const refused = await sso(sign({ sub: "w-1", email: "member@example.test" }), "embed");
    assert.equal(refused.status, 409);
    const { linkUrl } = await refused.json();

    const anonymous = await app.request(linkUrl);
    assert.equal(anonymous.status, 302);
    assert.ok(anonymous.headers.get("location").startsWith("/login?error="));
    assert.ok(cookieOf(anonymous).includes("app_link="));

    const wrong = await app.request(linkUrl, { headers });
    assert.equal(wrong.status, 302);
    assert.ok(wrong.headers.get("location").startsWith("/account?error="));
    assert.equal(await linkOf("w-1"), null);

    const login = await app.request("/api/auth/login", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "member@example.test", password: "member-password-1" }) });
    const memberCookie = cookieOf(login);
    const linked = await app.request(linkUrl, { headers: { Cookie: memberCookie } });
    assert.equal(linked.status, 302);
    assert.equal(linked.headers.get("location"), "/");
    assert.equal(await linkOf("w-1"), memberId);

    const tampered = await app.request(linkUrl.replace("ticket=", "ticket=x"), { headers: { Cookie: memberCookie } });
    assert.ok(tampered.headers.get("location").startsWith("/login?error="));
  `,
  ),
);
