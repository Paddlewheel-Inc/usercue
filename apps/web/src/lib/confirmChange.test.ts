import { describe, expect, test } from "bun:test";
import {
  appSignInChange,
  autoArchiveChange,
  boardAccessChange,
  changelogChange,
  confirmChange,
  emailDeliveryChange,
  emailProviderSwitch,
  guestFeedbackChange,
  isLastSignInMethod,
  listNames,
  onConfirmRequest,
  type PendingConfirm,
  passwordSignInChange,
  permissionRemoval,
  providerChange,
  providerRemoval,
  suspendChange,
  trustEmailsChange,
  twoFactorChange,
  userRoleRemoval,
} from "./confirmChange";

const roleNames: Record<number, string> = { 1: "Owner", 2: "Member", 3: "Beta testers" };
const roleName = (id: number) => roleNames[id] ?? "Unknown";

describe("confirmChange", () => {
  test("goes ahead without asking when nothing needs confirming", async () => {
    expect(await confirmChange(null)).toBe(true);
  });

  test("refuses a risky change when no dialog is mounted", async () => {
    expect(await confirmChange(guestFeedbackChange(false))).toBe(false);
  });

  test("resolves with the answer and clears the dialog", async () => {
    const seen: (PendingConfirm | null)[] = [];
    const stop = onConfirmRequest((request) => seen.push(request));
    const yes = confirmChange(guestFeedbackChange(false));
    seen[0]?.resolve(true);
    expect(await yes).toBe(true);
    const no = confirmChange(guestFeedbackChange(false));
    seen[2]?.resolve(false);
    seen[2]?.resolve(true);
    expect(await no).toBe(false);
    expect(seen.map((request) => request?.title ?? null)).toEqual([
      "Turn off guest posting?",
      null,
      "Turn off guest posting?",
      null,
    ]);
    stop();
  });
});

describe("switches that only ask when turned the risky way", () => {
  test("turning things back on to the safer state never asks", () => {
    expect(guestFeedbackChange(true)).toBeNull();
    expect(changelogChange(true)).toBeNull();
    expect(passwordSignInChange(false)).toBeNull();
    expect(appSignInChange(true)).toBeNull();
    expect(trustEmailsChange(false)).toBeNull();
    expect(twoFactorChange(false)).toBeNull();
    expect(suspendChange("Ana", false)).toBeNull();
    expect(emailDeliveryChange("SMTP", false, true)).toBeNull();
    expect(emailDeliveryChange("SMTP", true, true)).toBeNull();
    expect(providerChange("GitHub", true, true, false)).toBeNull();
    expect(providerChange("GitHub", false, false, false)).toBeNull();
  });

  test("turning them off asks", () => {
    expect(guestFeedbackChange(false)?.body).toBe(
      "People who aren't signed in won't be able to post, comment or vote until you turn it back on.",
    );
    expect(changelogChange(false)?.title).toBe("Hide the changelog?");
    expect(passwordSignInChange(true)?.danger).toBe(true);
    expect(appSignInChange(false)?.title).toBe("Turn off sign-in from your app?");
    expect(trustEmailsChange(true)?.danger).toBe(true);
    expect(twoFactorChange(true)?.title).toBe("Require two-factor for staff?");
    expect(suspendChange("Ana", true)?.title).toBe("Suspend Ana?");
    expect(emailDeliveryChange("Postbound", true, false)?.title).toBe(
      "Stop sending email with Postbound?",
    );
  });
});

describe("sign-in methods", () => {
  const providers = [
    { id: "github", enabled: true },
    { id: "google", enabled: false },
  ];

  test("the last method only counts while password sign-in is off", () => {
    expect(isLastSignInMethod(true, providers, "github")).toBe(true);
    expect(isLastSignInMethod(false, providers, "github")).toBe(false);
    expect(isLastSignInMethod(true, providers, "google")).toBe(false);
    expect(
      isLastSignInMethod(true, [...providers, { id: "discord", enabled: true }], "github"),
    ).toBe(false);
  });

  test("turning off or removing the last method warns that nobody can sign in", () => {
    const off = providerChange("GitHub", true, false, true);
    expect(off?.body).toContain("nobody, including you, will be able to sign in");
    expect(off?.danger).toBe(true);
    expect(providerChange("GitHub", true, false, false)?.body).not.toContain("nobody");
    expect(providerRemoval("GitHub", true).body).toContain("nobody");
    expect(providerRemoval("GitHub", false).body).not.toContain("nobody");
  });
});

describe("board access", () => {
  const board = "Ideas";

  test("asks when the audience gets smaller", () => {
    expect(
      boardAccessChange(
        board,
        { visibility: "public", roleIds: [] },
        { visibility: "members", roleIds: [] },
        roleName,
      )?.body,
    ).toBe("Guests won't see Ideas or its posts any more. Only people who are signed in will.");
    expect(
      boardAccessChange(
        board,
        { visibility: "members", roleIds: [] },
        { visibility: "roles", roleIds: [2, 3] },
        roleName,
      )?.body,
    ).toContain("Only people with the Member and Beta testers roles will see Ideas");
    expect(
      boardAccessChange(
        board,
        { visibility: "roles", roleIds: [2, 3] },
        { visibility: "roles", roleIds: [2] },
        roleName,
      )?.body,
    ).toContain("People with the Beta testers role won't see Ideas");
  });

  test("does not ask when the audience grows", () => {
    expect(
      boardAccessChange(
        board,
        { visibility: "members", roleIds: [] },
        { visibility: "public", roleIds: [] },
        roleName,
      ),
    ).toBeNull();
    expect(
      boardAccessChange(
        board,
        { visibility: "roles", roleIds: [2] },
        { visibility: "members", roleIds: [] },
        roleName,
      ),
    ).toBeNull();
    expect(
      boardAccessChange(
        board,
        { visibility: "roles", roleIds: [2] },
        { visibility: "roles", roleIds: [2, 3] },
        roleName,
      ),
    ).toBeNull();
  });
});

describe("roles and permissions", () => {
  const label = (id: string) => (id === "manage_posts" ? "Edit posts" : id);

  test("taking a permission from a role with people in it asks", () => {
    const ask = permissionRemoval(
      { name: "Moderator", userCount: 3 },
      ["manage_posts", "dashboard"],
      ["dashboard"],
      label,
    );
    expect(ask?.title).toBe("Take Edit posts away from Moderator?");
    expect(ask?.body).toStartWith("3 people with the Moderator role lose it straight away");
  });

  test("adding a permission, or changing an empty role, does not ask", () => {
    expect(
      permissionRemoval({ name: "Moderator", userCount: 3 }, [], ["manage_posts"], label),
    ).toBeNull();
    expect(
      permissionRemoval({ name: "Moderator", userCount: 0 }, ["manage_posts"], [], label),
    ).toBeNull();
  });

  test("taking a role from someone asks, giving one does not", () => {
    expect(userRoleRemoval("Ana", [1, 2], [2], roleName)?.title).toBe(
      "Remove the Owner role from Ana?",
    );
    expect(userRoleRemoval("Ana", [2], [2, 3], roleName)).toBeNull();
  });
});

describe("auto-archive", () => {
  test("asks when it starts or when it archives sooner", () => {
    expect(autoArchiveChange(30, 0)?.body).toContain("for 30 days or more");
    expect(autoArchiveChange(7, 30)).not.toBeNull();
  });

  test("does not ask when it stops or waits longer", () => {
    expect(autoArchiveChange(0, 30)).toBeNull();
    expect(autoArchiveChange(60, 30)).toBeNull();
    expect(autoArchiveChange(30, 30)).toBeNull();
  });
});

test("lists names in plain English", () => {
  expect(listNames([])).toBe("");
  expect(listNames(["A"])).toBe("A");
  expect(listNames(["A", "B"])).toBe("A and B");
  expect(listNames(["A", "B", "C"])).toBe("A, B, and C");
});

describe("emailProviderSwitch", () => {
  test("asks before another provider stops sending", () => {
    expect(emailProviderSwitch("Postbound", "SendGrid", false)).toEqual({
      title: "Send email with SendGrid instead?",
      body: "Postbound stops sending email. Its settings stay saved, so you can switch back.",
      action: "Switch",
    });
    expect(emailProviderSwitch("SendGrid", "Mailgun", true)?.body).toBe(
      "These settings replace the SendGrid ones, and email goes out through Mailgun.",
    );
  });

  test("doesn't ask when nothing sends yet or the provider stays the same", () => {
    expect(emailProviderSwitch(null, "SendGrid", false)).toBeNull();
    expect(emailProviderSwitch("SendGrid", "SendGrid", false)).toBeNull();
  });
});
