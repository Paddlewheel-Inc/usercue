import type { BoardVisibility } from "@usercue/shared";

export type Audience = "public" | "members";

export function boardAudience(visibilities: BoardVisibility[]): Audience | null {
  const [first] = visibilities;
  if (!first || first === "roles") return null;
  return visibilities.every((value) => value === first) ? first : null;
}

export function boardsToChange(
  boards: { slug: string; visibility: BoardVisibility }[],
  audience: Audience | null,
): string[] {
  if (!audience) return [];
  return boards.filter((board) => board.visibility !== audience).map((board) => board.slug);
}

interface SpamChecks {
  posts: boolean;
  comments: boolean;
  login: boolean;
}

interface CaptchaState {
  configured: boolean;
  actions: SpamChecks;
}

export function spamProtected(captcha: CaptchaState): boolean {
  const { posts, comments, login } = captcha.actions;
  return captcha.configured && posts && comments && login;
}

export interface AccessChoices {
  audience: Audience | null;
  guests: boolean;
  spam: boolean;
  changelog: boolean;
}

export interface AccessPatch {
  allowGuestFeedback: boolean;
  changelogEnabled: boolean;
  captchaPosts?: boolean;
  captchaComments?: boolean;
  captchaLogin?: boolean;
}

const NONE_LOCKED: SpamChecks = { posts: false, comments: false, login: false };

export function accessPatch(
  spamBefore: boolean,
  choices: AccessChoices,
  locked: SpamChecks = NONE_LOCKED,
): AccessPatch {
  const patch: AccessPatch = {
    allowGuestFeedback: choices.guests && choices.audience !== "members",
    changelogEnabled: choices.changelog,
  };
  if (choices.spam !== spamBefore) {
    if (!locked.posts) patch.captchaPosts = choices.spam;
    if (!locked.comments) patch.captchaComments = choices.spam;
    if (!locked.login) patch.captchaLogin = choices.spam;
  }
  return patch;
}

interface BrandingBefore {
  siteName: string | null;
  siteDescription: string | null;
  logoUrl: string | null;
  accent: string;
}

export interface BrandingChoices {
  name: string;
  description: string;
  logo: string;
  accent: string;
}

export function brandingPatch(before: BrandingBefore, choices: BrandingChoices) {
  const patch: { siteName: string; siteDescription: string; logoUrl?: string; accent?: string } = {
    siteName: choices.name.trim(),
    siteDescription: choices.description.trim(),
  };
  if (choices.logo !== (before.logoUrl ?? "")) patch.logoUrl = choices.logo;
  if (choices.accent !== before.accent) patch.accent = choices.accent;
  return patch;
}

export type InviteOutcome =
  | { email: string; kind: "link"; url: string; emailing: boolean }
  | { email: string; kind: "promoted"; name: string }
  | { email: string; kind: "pending" };

type InviteResponse =
  | { pending: true }
  | { promoted: true; name?: string | null }
  | { url: string; emailSent?: boolean; emailing?: boolean };

export function inviteOutcome(email: string, response: InviteResponse): InviteOutcome {
  if ("pending" in response) return { email, kind: "pending" };
  if ("promoted" in response) return { email, kind: "promoted", name: response.name || email };
  return { email, kind: "link", url: response.url, emailing: Boolean(response.emailing) };
}

export function inviteNeedsReading(outcome: InviteOutcome): boolean {
  return outcome.kind === "pending" || (outcome.kind === "link" && !outcome.emailing);
}
