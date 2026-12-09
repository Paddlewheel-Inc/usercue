import { describe, expect, test } from "bun:test";
import {
  accessPatch,
  boardAudience,
  boardsToChange,
  brandingPatch,
  inviteNeedsReading,
  inviteOutcome,
  spamProtected,
} from "./welcome";

describe("board audience", () => {
  test("is the visibility every board shares", () => {
    expect(boardAudience(["public", "public"])).toBe("public");
    expect(boardAudience(["members"])).toBe("members");
  });

  test("is unknown when boards differ, use roles, or there are none", () => {
    expect(boardAudience(["public", "members"])).toBeNull();
    expect(boardAudience(["roles"])).toBeNull();
    expect(boardAudience([])).toBeNull();
  });

  test("only boards that differ from the choice change", () => {
    const boards = [
      { slug: "ideas", visibility: "public" as const },
      { slug: "bugs", visibility: "members" as const },
    ];
    expect(boardsToChange(boards, "members")).toEqual(["ideas"]);
    expect(boardsToChange(boards, null)).toEqual([]);
  });
});

describe("spam protection", () => {
  const captcha = { configured: true, actions: { posts: true, comments: true, login: true } };

  test("is on only when posts, comments, and sign-in are all checked", () => {
    expect(spamProtected(captcha)).toBe(true);
    expect(spamProtected({ ...captcha, actions: { ...captcha.actions, login: false } })).toBe(
      false,
    );
    expect(spamProtected({ ...captcha, configured: false })).toBe(false);
  });
});

describe("access patch", () => {
  const choices = { audience: "public" as const, guests: true, spam: false, changelog: true };

  test("saves guests and the changelog, and leaves captchas alone when unchanged", () => {
    expect(accessPatch(false, choices)).toEqual({
      allowGuestFeedback: true,
      changelogEnabled: true,
    });
  });

  test("turns every captcha check on or off when spam protection changes", () => {
    expect(accessPatch(false, { ...choices, spam: true })).toMatchObject({
      captchaPosts: true,
      captchaComments: true,
      captchaLogin: true,
    });
    expect(accessPatch(true, choices)).toMatchObject({
      captchaPosts: false,
      captchaComments: false,
      captchaLogin: false,
    });
  });

  test("leaves out checks the server environment keeps on", () => {
    const locked = { posts: true, comments: false, login: true };
    const patch = accessPatch(false, { ...choices, spam: true }, locked);
    expect(patch).toEqual({
      allowGuestFeedback: true,
      changelogEnabled: true,
      captchaComments: true,
    });
  });

  test("guests can't post when only signed-in people can see the board", () => {
    expect(accessPatch(false, { ...choices, audience: "members" }).allowGuestFeedback).toBe(false);
  });
});

describe("branding patch", () => {
  const before = { siteName: "Acme", siteDescription: "", logoUrl: null, accent: "pink" };

  test("sends the name and description, and the logo and palette only when they change", () => {
    expect(
      brandingPatch(before, { name: " Acme ", description: " Ideas ", logo: "", accent: "pink" }),
    ).toEqual({ siteName: "Acme", siteDescription: "Ideas" });
    expect(
      brandingPatch(before, {
        name: "Acme",
        description: "",
        logo: "/api/uploads/logo.png",
        accent: "teal",
      }),
    ).toEqual({
      siteName: "Acme",
      siteDescription: "",
      logoUrl: "/api/uploads/logo.png",
      accent: "teal",
    });
  });

  test("removing a logo sends an empty address", () => {
    const withLogo = { ...before, logoUrl: "/api/uploads/old.png" };
    expect(
      brandingPatch(withLogo, { name: "Acme", description: "", logo: "", accent: "pink" }).logoUrl,
    ).toBe("");
  });
});

describe("invite outcome", () => {
  test("a new invite has a link and says whether it is being emailed", () => {
    expect(
      inviteOutcome("sam@example.com", {
        url: "https://x/join/abc",
        emailSent: false,
        emailing: true,
      }),
    ).toEqual({
      email: "sam@example.com",
      kind: "link",
      url: "https://x/join/abc",
      emailing: true,
    });
    expect(
      inviteOutcome("sam@example.com", { url: "https://x/join/abc", emailSent: false }),
    ).toMatchObject({ kind: "link", emailing: false });
  });

  test("an existing account is promoted, and an invite can wait for an owner", () => {
    expect(inviteOutcome("sam@example.com", { promoted: true, name: "Sam" })).toEqual({
      email: "sam@example.com",
      kind: "promoted",
      name: "Sam",
    });
    expect(inviteOutcome("sam@example.com", { pending: true })).toEqual({
      email: "sam@example.com",
      kind: "pending",
    });
  });
});

describe("an invite that needs reading before moving on", () => {
  const link = (emailing: boolean) =>
    inviteOutcome("sam@example.com", { url: "https://x/join/abc", emailing });

  test("is a link nobody is emailing, or one waiting for an owner", () => {
    expect(inviteNeedsReading(link(false))).toBe(true);
    expect(inviteNeedsReading(inviteOutcome("sam@example.com", { pending: true }))).toBe(true);
  });

  test("is not an emailed link or an account that was promoted", () => {
    expect(inviteNeedsReading(link(true))).toBe(false);
    expect(inviteNeedsReading(inviteOutcome("sam@example.com", { promoted: true }))).toBe(false);
  });
});
