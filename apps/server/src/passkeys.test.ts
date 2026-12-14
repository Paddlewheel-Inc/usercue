import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const authenticator = `
  import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
  const json = { "Content-Type": "application/json" };
  const cookieOf = (res) => res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).filter((v) => !v.endsWith("=")).join("; ");
  const merge = (...parts) => parts.filter(Boolean).join("; ");
  const post = (path, h, body) => app.request(path, { method: "POST", headers: h, body: JSON.stringify(body ?? {}) });
  const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
  const sha = (data) => createHash("sha256").update(data).digest();
  const head = (major, n) => n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  const cbor = (value) => {
    if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
    if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
    if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
    const entries = value instanceof Map ? [...value.entries()] : Object.entries(value);
    return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
  };
  function device() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });
    const credentialId = randomBytes(16);
    let count = 0;
    const flags = (uv) => 0x01 | (uv ? 0x04 : 0);
    const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: "http://localhost", crossOrigin: false }));
    return {
      id: b64(credentialId),
      register(options) {
        const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]);
        const len = Buffer.from([credentialId.length >> 8, credentialId.length & 255]);
        const authData = Buffer.concat([sha(options.rp.id), Buffer.from([flags(true) | 0x40]), Buffer.alloc(4), Buffer.alloc(16), len, credentialId, cbor(cose)]);
        return {
          id: b64(credentialId), rawId: b64(credentialId), type: "public-key",
          response: {
            clientDataJSON: b64(clientData("webauthn.create", options.challenge)),
            attestationObject: b64(cbor({ fmt: "none", attStmt: {}, authData })),
            transports: ["internal", "hybrid", "smart-card"],
          },
        };
      },
      assert(options, uv = true) {
        count++;
        const counter = Buffer.from([0, 0, 0, count]);
        const authData = Buffer.concat([sha(options.rpId), Buffer.from([flags(uv)]), counter]);
        const data = clientData("webauthn.get", options.challenge);
        const signature = sign("sha256", Buffer.concat([authData, sha(data)]), privateKey);
        return {
          id: b64(credentialId), rawId: b64(credentialId), type: "public-key",
          response: { clientDataJSON: b64(data), authenticatorData: b64(authData), signature: b64(signature) },
        };
      },
    };
  }
  async function addPasskey(h, key, name) {
    const res = await post("/api/auth/passkeys/options", h);
    assert.equal(res.status, 200);
    const options = await res.json();
    assert.equal(options.rp.id, "localhost");
    assert.equal(options.authenticatorSelection.residentKey, "required");
    return post("/api/auth/passkeys", { ...h, Cookie: merge(h.Cookie, cookieOf(res)) }, { name, response: key.register(options) });
  }
  const confirm = (h, body) => post("/api/auth/confirm", h, body);
  async function passkeySignIn(key, uv = true) {
    const res = await post("/api/auth/login/passkey/options", json);
    assert.equal(res.status, 200);
    const options = await res.json();
    assert.equal(options.userVerification, "required");
    const body = { response: key.assert(options, uv) };
    const signedIn = await post("/api/auth/login/passkey", { ...json, Cookie: cookieOf(res) }, body);
    return { signedIn, replay: () => post("/api/auth/login/passkey", { ...json, Cookie: cookieOf(res) }, body) };
  }
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "passkeys register, sign in, act as a second factor and refuse misuse",
  () =>
    withDatabase(
      staffSession +
        authenticator +
        `
    import { totpCode } from "./apps/server/src/totp";
    import { sessionKey } from "./apps/server/src/secret";

    assert.equal((await post("/api/auth/passkeys/options", json)).status, 401);
    assert.equal((await app.request("/api/auth/passkeys")).status, 401);

    const fresh = await post("/api/auth/passkeys/options", headers);
    assert.equal(fresh.status, 403, "a fresh sign-in alone can't add a passkey");
    assert.equal((await fresh.json()).code, "confirm_required");
    assert.equal((await confirm(headers, { password: "wrong-password" })).status, 400);
    assert.equal((await confirm(headers, { password })).status, 200);

    const laptop = device();
    const added = await addPasskey(headers, laptop, "  Laptop  ");
    assert.equal(added.status, 200);
    const { passkeys } = await added.json();
    assert.equal(passkeys.length, 1);
    assert.equal(passkeys[0].name, "Laptop");
    assert.equal(typeof passkeys[0].createdAt, "number");
    const stored = await db.query("SELECT transports, counter FROM passkeys").get();
    assert.equal(stored.transports, "hybrid,internal");
    assert.equal(Number(stored.counter), 0);

    const again = await addPasskey(headers, laptop, "Copy");
    assert.equal(again.status, 409);

    const noCookie = await post("/api/auth/passkeys/options", headers);
    const unbound = await post("/api/auth/passkeys", headers, { response: device().register(await noCookie.json()) });
    assert.equal(unbound.status, 400);

    const { signedIn, replay } = await passkeySignIn(laptop);
    assert.equal(signedIn.status, 200);
    assert.ok(cookieOf(signedIn).includes("sid="));
    assert.equal((await replay()).status, 401);
    const used = await db.query("SELECT counter, last_used_at FROM passkeys").get();
    assert.equal(Number(used.counter), 1);
    assert.ok(Number(used.last_used_at) > 0);

    assert.equal((await passkeySignIn(laptop, false)).signedIn.status, 401);
    assert.equal((await passkeySignIn(device())).signedIn.status, 401);

    const totp = await (await post("/api/auth/two-factor/setup", headers)).json();
    assert.equal((await post("/api/auth/two-factor/enable", headers, { code: await totpCode(totp.secret) })).status, 200);
    const viaPasskey = await passkeySignIn(laptop);
    assert.equal(viaPasskey.signedIn.status, 200, "a passkey sign-in counts as both factors");

    const memberPassword = crypto.randomUUID();
    const member = await db.query("INSERT INTO users (name,email,password_hash) VALUES ('M','m@example.test',?) RETURNING id").get(await Bun.password.hash(memberPassword));
    const memberLogin = await post("/api/auth/login", json, { email: "m@example.test", password: memberPassword });
    const memberHeaders = { ...json, Cookie: cookieOf(memberLogin) };
    const phone = device();
    assert.equal((await confirm(memberHeaders, { password: memberPassword })).status, 200);
    assert.equal((await addPasskey(memberHeaders, phone, "Phone")).status, 200);
    const memberKeys = (await (await app.request("/api/auth/passkeys", { headers: memberHeaders })).json()).passkeys;
    assert.equal(memberKeys.length, 1);
    const staffKeys = (await (await app.request("/api/auth/passkeys", { headers })).json()).passkeys;
    assert.equal(staffKeys.length, 1);
    const steal = await app.request("/api/auth/passkeys/" + staffKeys[0].id, { method: "DELETE", headers: memberHeaders });
    assert.equal(steal.status, 404);

    const later = Math.floor(Date.now() / 1000) + 3600;
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const appToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at,source) VALUES (?,?,?,?,'app')").run(sessionKey(appToken), member.id, later, Math.floor(Date.now() / 1000));
    const appHeaders = { ...json, Cookie: "sid=" + appToken };
    assert.equal((await (await app.request("/api/auth/me", { headers: appHeaders })).json()).user.id, member.id, "the app session itself works");
    assert.equal((await post("/api/auth/passkeys/options", appHeaders)).status, 403, "an app sign-in session can't add a passkey");
    assert.equal((await app.request("/api/auth/passkeys", { headers: appHeaders })).status, 403);
    assert.equal((await app.request("/api/auth/passkeys/" + memberKeys[0].id, { method: "DELETE", headers: appHeaders })).status, 403);
    const embedToken = randomBytes(32).toString("base64url");
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at,source) VALUES (?,?,?,0,'embed')").run(sessionKey(embedToken), member.id, later);
    const embedHeaders = { ...json, "x-embed-session": embedToken };
    assert.equal((await post("/api/auth/passkeys/options", embedHeaders)).status, 403, "an embed session can't add a passkey");
    assert.equal((await post("/api/auth/passkeys/options", { ...embedHeaders, Cookie: memberHeaders.Cookie })).status, 403);
    assert.equal((await app.request("/api/auth/passkeys", { headers: memberHeaders })).status, 200);

    const login = await post("/api/auth/login", json, { email: "staff@example.test", password });
    assert.equal((await login.json()).twoFactor, true);
    const pending = { ...json, Cookie: cookieOf(login) };
    const wrongOptions = await post("/api/auth/login/two-factor/passkey/options", pending);
    assert.equal(wrongOptions.status, 200);
    const wrongBody = await wrongOptions.json();
    assert.equal(wrongBody.allowCredentials.length, 1);
    const wrong = await post("/api/auth/login/two-factor/passkey", { ...json, Cookie: merge(pending.Cookie, cookieOf(wrongOptions)) }, { response: phone.assert(wrongBody) });
    assert.equal(wrong.status, 401, "someone else's passkey can't pass this account's check");

    const options = await post("/api/auth/login/two-factor/passkey/options", pending);
    const optionsBody = await options.json();
    const passed = await post("/api/auth/login/two-factor/passkey", { ...json, Cookie: merge(pending.Cookie, cookieOf(options)) }, { response: laptop.assert(optionsBody, false) });
    assert.equal(passed.status, 200);
    assert.ok(cookieOf(passed).includes("sid="));

    assert.equal((await post("/api/auth/login/two-factor/passkey/options", json)).status, 410);

    const memberLogin2 = await post("/api/auth/login", json, { email: "m@example.test", password: memberPassword });
    assert.equal((await memberLogin2.json()).twoFactor, false, "a passkey alone doesn't add a check to password sign-in");

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(member.id);
    assert.equal((await passkeySignIn(phone)).signedIn.status, 401);

    const removed = await app.request("/api/auth/passkeys/" + staffKeys[0].id, { method: "DELETE", headers });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).passkeys.length, 0);
    assert.equal((await passkeySignIn(laptop)).signedIn.status, 401);

    const oauthUser = await db.query("INSERT INTO users (name,email,password_hash) VALUES ('O',NULL,'') RETURNING id").get();
    const oauthToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at) VALUES (?,?,?,?)").run(sessionKey(oauthToken), oauthUser.id, later, Math.floor(Date.now() / 1000));
    const oauthOptions = await post("/api/auth/passkeys/options", { ...json, Cookie: "sid=" + oauthToken });
    assert.equal(oauthOptions.status, 400, "an account with no password can't add a passkey");

    await db.query("UPDATE users SET suspended = 0 WHERE id = ?").run(member.id);
    assert.equal((await passkeySignIn(phone)).signedIn.status, 200);
    await db.query("UPDATE workspace SET oauth_only = 1 WHERE id = 1").run();
    assert.equal((await post("/api/auth/login/passkey/options", json)).status, 403, "connected accounts only turns passkey sign-in off");
    await db.query("UPDATE workspace SET oauth_only = 0 WHERE id = 1").run();

    const { createResetToken } = await import("./apps/server/src/password-reset");
    const resetToken = await createResetToken(member.id, null);
    const reset = await post("/api/auth/password/reset/" + resetToken, json, { password: crypto.randomUUID() });
    assert.equal(reset.status, 200);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM passkeys WHERE user_id = ?").get(member.id)).n, 0, "a password reset removes passkeys");
    assert.equal((await passkeySignIn(phone)).signedIn.status, 401);

    const p2 = crypto.randomUUID();
    const changer = await db.query("INSERT INTO users (name,email,password_hash) VALUES ('C','c@example.test',?) RETURNING id").get(await Bun.password.hash(p2));
    const changerHeaders = { ...json, Cookie: cookieOf(await post("/api/auth/login", json, { email: "c@example.test", password: p2 })) };
    assert.equal((await confirm(changerHeaders, { password: p2 })).status, 200);
    const tablet = device();
    assert.equal((await addPasskey(changerHeaders, tablet, "Tablet")).status, 200);
    const changed = await app.request("/api/auth/me", { method: "PATCH", headers: changerHeaders, body: JSON.stringify({ password: crypto.randomUUID(), currentPassword: p2 }) });
    assert.equal(changed.status, 200);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM passkeys WHERE user_id = ?").get(changer.id)).n, 0, "a password change removes passkeys");

    const { hashSecret } = await import("./apps/server/src/secret");
    const tfaToken = crypto.randomUUID();
    await db.query("INSERT INTO two_factor_challenges (id,user_id,expires_at,source) VALUES (?,?,?,'app')").run(hashSecret(tfaToken), owner.id, later);
    const appTwoFactor = await post("/api/auth/login/two-factor", { ...json, Cookie: "tfa=" + tfaToken }, { code: await totpCode(totp.secret, Date.now() + 30_000) });
    assert.equal(appTwoFactor.status, 200);
    const appSid = cookieOf(appTwoFactor).split("; ").find((v) => v.startsWith("sid=")).slice(4);
    assert.equal((await db.query("SELECT source FROM sessions WHERE id = ?").get(sessionKey(appSid))).source, "app", "an app sign-in stays an app session after two-factor");

    const { BACKUP_TABLES } = await import("./apps/server/src/backup");
    assert.ok(!BACKUP_TABLES.includes("passkeys"));
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "adding a passkey emails the account owner, even with update emails off",
  () =>
    withDatabase(
      staffSession +
        authenticator +
        `
    import { env } from "./apps/server/src/env";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "team@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1, site_name = 'Acme & <b>Co</b>'");
    await db.exec("UPDATE users SET email_updates = 0");

    assert.equal((await confirm(headers, { password })).status, 200);
    const added = await addPasskey(headers, device(), '<img src=x onerror="alert(1)">');
    assert.equal(added.status, 200);
    for (let i = 0; i < 20 && sent.length === 0; i++) await Bun.sleep(25);
    assert.equal(sent.length, 1);
    const mail = sent[0];
    assert.equal(mail.to, "staff@example.test");
    assert.equal(mail.subject, "A passkey was added to your Acme & <b>Co</b> account");
    assert.ok(mail.html.includes("Acme &amp; &lt;b&gt;Co&lt;/b&gt;"), "the workspace name is escaped");
    assert.ok(!mail.html.includes("<img"), "the passkey name is escaped");
    assert.ok(mail.html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
    assert.ok(mail.html.includes("http://localhost/account#passkeys"));
    assert.ok(mail.html.includes("change your password"));

    sent.length = 0;
    await addPasskey(headers, device(), "Second");
    const failed = await post("/api/auth/passkeys", headers, { response: device().register({ challenge: "x", rp: { id: "localhost" } }) });
    assert.equal(failed.status, 400);
    for (let i = 0; i < 20 && sent.length < 1; i++) await Bun.sleep(25);
    await Bun.sleep(100);
    assert.equal(sent.length, 1, "only a saved passkey sends an email");
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "adding a passkey can't race a password change or the passkey limit",
  () =>
    withDatabase(
      staffSession +
        authenticator +
        `
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    assert.equal((await confirm(headers, { password })).status, 200);

    const options = await post("/api/auth/passkeys/options", headers);
    const finishHeaders = { ...headers, Cookie: merge(headers.Cookie, cookieOf(options)) };
    const body = { name: "Racer", response: device().register(await options.json()) };
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let locked;
    const lockTaken = new Promise((resolve) => { locked = resolve; });
    const change = db.transaction(async () => {
      await db.query("SELECT id FROM users WHERE id = ? FOR UPDATE").get(owner.id);
      await db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await Bun.password.hash("changed-password"), owner.id);
      locked();
      await gate;
    });
    await lockTaken;
    const saving = post("/api/auth/passkeys", finishHeaders, body);
    await Bun.sleep(300);
    release();
    await change;
    assert.equal((await saving).status, 400, "a save that waited on a password change is refused");
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM passkeys").get()).n, 0);

    await db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await Bun.password.hash(password), owner.id);
    assert.equal((await confirm(headers, { password })).status, 200);
    for (let i = 0; i < 19; i++) {
      await db.query("INSERT INTO passkeys (user_id, credential_id, public_key, name) VALUES (?, ?, 'x', 'Old')").run(owner.id, "filler-" + i);
    }
    const first = await post("/api/auth/passkeys/options", headers);
    const second = await post("/api/auth/passkeys/options", headers);
    const [a, b] = await Promise.all([
      post("/api/auth/passkeys", { ...headers, Cookie: merge(headers.Cookie, cookieOf(first)) }, { name: "A", response: device().register(await first.json()) }),
      post("/api/auth/passkeys", { ...headers, Cookie: merge(headers.Cookie, cookieOf(second)) }, { name: "B", response: device().register(await second.json()) }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 400], "only one of two simultaneous adds fits under the limit");
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM passkeys WHERE user_id = ?").get(owner.id)).n, 20);
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "passkey challenges stay with their purpose and person, and need a known address",
  () =>
    withDatabase(
      staffSession +
        authenticator +
        `
    import { env } from "./apps/server/src/env";
    import { totpCode } from "./apps/server/src/totp";
    assert.equal((await confirm(headers, { password })).status, 200);
    const laptop = device();
    assert.equal((await addPasskey(headers, laptop, "Laptop")).status, 200);

    const memberPassword = crypto.randomUUID();
    await db.query("INSERT INTO users (name,email,password_hash) VALUES ('M','m@example.test',?)").run(await Bun.password.hash(memberPassword));
    const memberHeaders = { ...json, Cookie: cookieOf(await post("/api/auth/login", json, { email: "m@example.test", password: memberPassword })) };
    assert.equal((await confirm(memberHeaders, { password: memberPassword })).status, 200);
    const memberOptions = await post("/api/auth/passkeys/options", memberHeaders);
    const borrowed = await post("/api/auth/passkeys", { ...headers, Cookie: merge(headers.Cookie, cookieOf(memberOptions)) }, { response: device().register(await memberOptions.json()) });
    assert.equal(borrowed.status, 400, "someone else's add challenge can't be used");

    const totp = await (await post("/api/auth/two-factor/setup", headers)).json();
    assert.equal((await post("/api/auth/two-factor/enable", headers, { code: await totpCode(totp.secret) })).status, 200);
    const login = await post("/api/auth/login", json, { email: "staff@example.test", password });
    const signInOptions = await post("/api/auth/login/passkey/options", json);
    const crossed = await post("/api/auth/login/two-factor/passkey", { ...json, Cookie: merge(cookieOf(login), cookieOf(signInOptions)) }, { response: laptop.assert(await signInOptions.json()) });
    assert.equal(crossed.status, 401, "a sign-in challenge can't pass the two-factor check");

    const options = await post("/api/auth/login/passkey/options", json);
    const body = { response: laptop.assert(await options.json()) };
    await db.query("UPDATE workspace SET oauth_only = 1 WHERE id = 1").run();
    assert.equal((await post("/api/auth/login/passkey", { ...json, Cookie: cookieOf(options) }, body)).status, 403, "connected accounts only refuses the sign-in call too");
    await db.query("UPDATE workspace SET oauth_only = 0 WHERE id = 1").run();

    assert.equal((await (await app.request("/api/auth/methods")).json()).passkeys, true);
    env.production = true; env.publicUrl = ""; env.publicDomain = "";
    const methods = await (await app.request("/api/auth/methods")).json();
    assert.equal(methods.passkeys, false, "the sign-in page hides passkeys without a known address");
    const refused = await post("/api/auth/login/passkey/options", json);
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /PUBLIC_URL/);
    assert.equal((await post("/api/auth/passkeys/options", headers)).status, 400);
    assert.equal((await app.request("/api/auth/passkeys", { headers })).status, 200, "existing passkeys can still be listed");
    env.publicUrl = "https://feedback.example.test";
    assert.equal((await (await app.request("/api/auth/methods")).json()).passkeys, true);
    const configured = await (await post("/api/auth/login/passkey/options", json)).json();
    assert.equal(configured.rpId, "feedback.example.test", "PUBLIC_URL sets the passkey address");
    `,
    ),
);
