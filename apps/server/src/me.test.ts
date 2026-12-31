import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "GET /api/auth/me reports the workspace to guests, members and staff",
  () =>
    withDatabase(`
    import { setSystemTime } from "bun:test";
    setSystemTime(new Date("2026-11-15T12:00:00Z"));
    import { app } from "./apps/server/src/app";
    import { initRoles, setUserRoles, staffRoleId } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    await initRoles();
    const me = async (headers = {}) => {
      const text = await (await app.request("/api/auth/me", { headers })).text();
      return { text, json: JSON.parse(text) };
    };
    const captcha = (choice, posts, login) => ({
      provider: "altcha", siteKey: "", configured: true,
      available: { recaptcha: false, hcaptcha: false, altcha: true },
      actions: { posts, comments: false, login, setup: false },
      fromEnv: { posts: false, comments: false, login: false, setup: false },
      providerFromEnv: false, choice,
    });

    assert.equal((await me()).text, JSON.stringify({
      user: null, identity: null, needsSetup: true, setupKeyRequired: false, allowGuestFeedback: true,
      customerTags: false, customerTagsRequired: false, changelogEnabled: false, roadmapEnabled: true, staffPageEnabled: false,
      liveUpdates: true, uploadLimits: { imageBytes: 1500000, videoBytes: 32000000 }, assignmentMode: "off",
      aiEnabled: false, triageBoards: [], captcha: captcha(null, false, false), analyticsId: null,
      installPrompt: true, accent: "pink", logoUrl: null, logoDarkUrl: null, siteName: "UserCue", faviconUrl: "/usercue.svg",
      hideBranding: false,
      errorPages: { notFound: { enabled: false, title: "", message: "" }, error: { title: "", message: "" } },
      customCss: null, season: { theme: "off", hats: true, effects: true }, recapEnabled: true,
      recapYear: 2026, hasRecap: false, recapPastYear: null, unreadMessages: 0, onboarding: false, visitorGuide: false, onlineIndicators: true, maintenance: null,
    }));

    const setup = await app.request("/api/auth/setup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Staff", email: "staff@example.test", password: crypto.randomUUID() }),
    });
    assert.equal(setup.status, 200);
    const staff = { Cookie: setup.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
    const person = await db.query("INSERT INTO users (name, email) VALUES ('Robin', 'robin@example.test') RETURNING id").get();
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), person.id, 4102444800);
    const member = { Cookie: "sid=" + token };
    await db.query("INSERT INTO messages (user_id, sender_name, body) VALUES (?, 'Staff', 'Hello')").run(person.id);
    await db.query("INSERT INTO boards (slug, name, triage) VALUES ('bugs', 'Bugs', 1)").run();
    await db.query(\`UPDATE workspace SET
      allow_guest_feedback = 0, customer_tags = 1, customer_tags_required = 1, changelog_enabled = 1,
      staff_page_enabled = 1, upload_limit_enabled = 1, upload_limit_image_mb = 3, upload_limit_video_mb = 0,
      assignment_mode = 'auto', ai_enabled = 1, ai_base_url = 'https://ai.example.test/v1', ai_model = 'small',
      triage_enabled = 1, captcha_provider = 'altcha', captcha_posts = 1, captcha_login = 1,
      analytics_enabled = 1, analytics_id = 'G-TEST123', accent = '#AABBCC',
      logo_url = ' https://cdn.example.test/logo.png ', logo_dark_url = '', site_name = 'Acme feedback',
      favicon_url = 'https://cdn.example.test/icon.png', hide_branding = 1, not_found_page = 1,
      not_found_title = 'Lost', not_found_message = 'Nothing here', error_title = 'Oops',
      error_message = 'Try again', custom_css = '.uc-header { color: red; }', seasonal_theme = 'halloween',
      seasonal_hats = 0, seasonal_effects = 1, recap_enabled = 0, onboarding_pending = 1,
      visitor_guide = 1, online_indicators = 0
      WHERE id = 1\`).run();

    const guest = {
      user: null, identity: null, needsSetup: false, setupKeyRequired: false, allowGuestFeedback: false,
      customerTags: true, customerTagsRequired: true, changelogEnabled: true, roadmapEnabled: true, staffPageEnabled: true,
      liveUpdates: true, uploadLimits: { imageBytes: 3000000, videoBytes: 100000000 }, assignmentMode: "auto",
      aiEnabled: false, triageBoards: [], captcha: captcha("altcha", true, true), analyticsId: "G-TEST123",
      installPrompt: true, accent: "#aabbcc", logoUrl: "https://cdn.example.test/logo.png", logoDarkUrl: null,
      siteName: "Acme feedback", faviconUrl: "https://cdn.example.test/icon.png", hideBranding: true,
      errorPages: {
        notFound: { enabled: true, title: "Lost", message: "Nothing here" },
        error: { title: "Oops", message: "Try again" },
      },
      customCss: "bcf84e81dab4c631", season: { theme: "halloween", hats: false, effects: true },
      recapEnabled: false, recapYear: 2026, hasRecap: false, recapPastYear: null, unreadMessages: 0, onboarding: false, visitorGuide: true, onlineIndicators: false,
      maintenance: null,
    };
    assert.equal((await me()).text, JSON.stringify(guest));

    const robin = await me(member);
    assert.deepEqual([robin.json.user.name, robin.json.user.staff], ["Robin", false]);
    assert.equal(robin.text, JSON.stringify({ ...guest, user: robin.json.user, unreadMessages: 1 }));

    const owner = await me(staff);
    assert.deepEqual([owner.json.user.name, owner.json.user.staff], ["Staff", true]);
    assert.equal(owner.text, JSON.stringify({
      ...guest, user: owner.json.user, aiEnabled: true, triageBoards: ["feature-requests", "bugs"], onboarding: true,
    }));

    assert.equal(robin.json.user.owner, false);
    assert.equal(owner.json.user.owner, true);
    const kit = await db.query("INSERT INTO users (name, email) VALUES ('Kit', 'kit@example.test') RETURNING id").get();
    await setUserRoles(kit.id, [await staffRoleId()]);
    const kitToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(kitToken), kit.id, 4102444800);
    const helper = (await me({ Cookie: "sid=" + kitToken })).json.user;
    assert.deepEqual([helper.staff, helper.owner], [true, false]);

    await db.query("UPDATE workspace SET maintenance_mode = 1, maintenance_reason = 'Back soon' WHERE id = 1").run();
    assert.deepEqual((await me()).json.maintenance, { message: "Back soon", bypass: false });
    assert.deepEqual((await me(staff)).json.maintenance, { message: "Back soon", bypass: true });
  `),
);
