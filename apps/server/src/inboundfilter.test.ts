import { describe, expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { normalizeAllowEntry, recipientAllowed } from "./inboundfilter";

describe("recipientAllowed", () => {
  test("accepts everything when the list is empty", () => {
    expect(recipientAllowed(["anything@example.com"], [])).toBe(true);
    expect(recipientAllowed([], [])).toBe(true);
  });

  test("matches full addresses and local parts", () => {
    const list = ["feedback@example.com", "ideas"];
    expect(recipientAllowed(["Feedback@Example.com"], list)).toBe(true);
    expect(recipientAllowed(['"Team" <ideas@other.test>'], list)).toBe(true);
    expect(recipientAllowed(["feedback+bugs@example.com"], list)).toBe(true);
    expect(recipientAllowed(["ideas+roadmap@example.com"], list)).toBe(true);
    expect(recipientAllowed(["feedback@other.test"], list)).toBe(false);
    expect(recipientAllowed(["sales@example.com", "ideas@example.com"], list)).toBe(true);
    expect(recipientAllowed(["sales@example.com"], list)).toBe(false);
    expect(recipientAllowed([], list)).toBe(false);
  });

  test("rejects entries that are not addresses", () => {
    expect(normalizeAllowEntry(" Support@Example.com ")).toBe("support@example.com");
    expect(normalizeAllowEntry("support")).toBe("support");
    expect(normalizeAllowEntry("not an address")).toBeNull();
    expect(normalizeAllowEntry("a@b@c")).toBeNull();
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)("email in ignores addresses off the allow list", () =>
  withDatabase(`
    ${staffSession}
    import { ingest } from "./apps/server/src/inbound";
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const save = (allowedAddresses) => app.request("/api/settings/email-in", { method: "PATCH", headers, body: JSON.stringify({ allowedAddresses }) });
    assert.equal((await save(["not valid"])).status, 400);
    assert.deepEqual((await (await save(["Feedback@Example.com", "ideas", "ideas"])).json()).allowedAddresses, ["feedback@example.com", "ideas"]);
    const mail = (to) => ingest({ from: "Ada <ada@example.test>", to: [to], subject: "Hello", text: "Body" });
    const ignored = await mail("sales@example.com");
    assert.equal(ignored.ok, false);
    assert.match(ignored.message, /accepted address/);
    assert.equal((await mail("feedback@example.com")).ok, true);
    assert.equal((await mail("ideas@example.com")).ok, true);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM posts").get()).n, 2);
    await save([]);
    assert.equal((await mail("sales@example.com")).ok, true);
  `),
);
