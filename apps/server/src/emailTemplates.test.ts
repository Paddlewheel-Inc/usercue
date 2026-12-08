import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff customise email wording and the sender name, with safe placeholders",
  () =>
    withDatabase(`
    ${staffSession}
    import { env } from "./apps/server/src/env";
    import { sendNoticeEmail } from "./apps/server/src/followers";
    import { sendInviteEmail } from "./apps/server/src/mail";
    import { withSenderName } from "./apps/server/src/sender";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "UserCue <noreply@example.test>";
    await db.exec("UPDATE workspace SET postbound_enabled = 1, site_name = 'Acme'");
    const call = async (method, path, body) => {
      const res = await app.request("/api/settings" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const notice = {
      kind: "status", origin: "https://feedback.example.test", title: "Dark <mode>",
      statusName: "Planned", actorName: "Sam", path: "/post/1",
    };

    const initial = await call("GET", "/email-templates");
    assert.equal(initial.status, 200);
    assert.equal(initial.json.templates.status.subject, "");
    assert.equal(initial.json.watermark, true);

    await sendNoticeEmail("a@example.test", 1, notice);
    assert.equal(sent[0].from, "UserCue <noreply@example.test>");
    assert.equal(sent[0].subject, "Planned: Dark <mode>");
    assert.ok(!sent[0].html.includes("Sent with UserCue"));

    const bad = await call("PUT", "/email-templates/invite", {
      sender: "", subject: "{post} for you", heading: "", message: "", button: "",
    });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /\\{post\\}/);
    assert.equal((await call("PUT", "/email-templates/nope", {
      sender: "", subject: "", heading: "", message: "", button: "",
    })).status, 400);

    const saved = await call("PUT", "/email-templates/status", {
      sender: "{actor} at {site}",
      subject: "{post} is now {status}",
      heading: "Good news <b>",
      message: "{actor} moved {post} to {status}.\\nThanks for voting!",
      button: "Take a look",
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.templates.status.sender, "{actor} at {site}");

    sent.length = 0;
    await sendNoticeEmail("a@example.test", 1, notice);
    const mail = sent[0];
    assert.equal(mail.from, '"Sam at Acme" <noreply@example.test>');
    assert.equal(mail.subject, "Dark <mode> is now Planned");
    assert.ok(mail.html.includes("Good news &lt;b&gt;"));
    assert.ok(mail.html.includes("<strong>Sam</strong> moved <strong>Dark &lt;mode&gt;</strong> to <strong>Planned</strong>.<br>Thanks for voting!"));
    assert.ok(mail.html.includes("Take a look"));
    assert.ok(mail.html.includes("Sent with UserCue"));

    await call("PUT", "/email-templates/status", { sender: "", subject: "", heading: "", message: "", button: "" });
    sent.length = 0;
    await sendNoticeEmail("a@example.test", 1, notice);
    assert.equal(sent[0].subject, "Planned: Dark <mode>");
    assert.equal(sent[0].from, "UserCue <noreply@example.test>");

    await call("PUT", "/email-templates/invite", {
      sender: "The {site} team", subject: "Come help us at {site}", heading: "", message: "", button: "",
    });
    sent.length = 0;
    await sendInviteEmail("new@example.test", "https://feedback.example.test/invite/x");
    assert.equal(sent[0].subject, "Come help us at Acme");
    assert.equal(sent[0].from, '"The Acme team" <noreply@example.test>');
    assert.ok(sent[0].html.includes("Accept invite"));

    assert.equal(withSenderName("noreply@example.test", 'Evil" <x@y>\\r\\nBcc: z'), '"Evil x@y Bcc: z" <noreply@example.test>');
    assert.equal(withSenderName("noreply@example.test", "   "), "noreply@example.test");

    const audit = await db.query("SELECT summary FROM audit_log ORDER BY id").all();
    assert.ok(audit.some((row) => row.summary === "Changed the “Status changes” email template"));
    assert.ok(audit.some((row) => row.summary === "Reset the “Status changes” email template"));
  `),
  30000,
);
