export const EMAIL_TEMPLATE_KINDS = ["status", "comment", "shipped", "mention", "invite"] as const;
export type EmailTemplateKind = (typeof EMAIL_TEMPLATE_KINDS)[number];
export const EMAIL_TEMPLATE_FIELDS = ["sender", "subject", "heading", "message", "button"] as const;
export type EmailTemplateField = (typeof EMAIL_TEMPLATE_FIELDS)[number];
export type EmailTemplate = Record<EmailTemplateField, string>;

export const EMAIL_TEMPLATE_LIMITS: Record<EmailTemplateField, number> = {
  sender: 60,
  subject: 120,
  heading: 120,
  message: 600,
  button: 40,
};

export const EMAIL_TEMPLATE_INFO: Record<
  EmailTemplateKind,
  { label: string; when: string; placeholders: readonly string[]; defaults: EmailTemplate }
> = {
  status: {
    label: "Status changes",
    when: "Sent to followers when a suggestion they follow changes status.",
    placeholders: ["site", "post", "status", "actor"],
    defaults: {
      sender: "",
      subject: "{status}: {post}",
      heading: "{status}: {post}",
      message: "A suggestion you follow moved to {status}.",
      button: "See the update",
    },
  },
  comment: {
    label: "Team replies",
    when: "Sent to followers when the team comments on a suggestion they follow.",
    placeholders: ["site", "post", "actor"],
    defaults: {
      sender: "",
      subject: "{actor} replied on “{post}”",
      heading: "{actor} replied",
      message: "The team commented on {post}, a suggestion you follow.",
      button: "Open comment",
    },
  },
  shipped: {
    label: "Shipped",
    when: "Sent to voters when a suggestion they voted for reaches a complete status.",
    placeholders: ["site", "post", "status"],
    defaults: {
      sender: "",
      subject: "{status}: {post}",
      heading: "{status}: {post}",
      message: "A suggestion you follow just moved to {status}.",
      button: "See the update",
    },
  },
  mention: {
    label: "Mentions",
    when: "Sent when someone mentions a person in a comment.",
    placeholders: ["site", "post", "actor"],
    defaults: {
      sender: "",
      subject: "{actor} mentioned you on “{post}”",
      heading: "{actor} mentioned you",
      message: "You were mentioned in a comment on {post}.",
      button: "Open comment",
    },
  },
  invite: {
    label: "Staff invites",
    when: "Sent when someone is invited to join the team.",
    placeholders: ["site"],
    defaults: {
      sender: "",
      subject: "You're invited to the {site} workspace",
      heading: "Join the workspace",
      message:
        "You were invited to help triage feedback. Use this link to create your staff account.",
      button: "Accept invite",
    },
  },
};

export const EMAIL_PLACEHOLDER_LABELS: Record<string, string> = {
  site: "Workspace name",
  post: "Suggestion title",
  status: "New status",
  actor: "Person who acted",
};

export const EMAIL_SAMPLE_VALUES: Record<string, string> = {
  site: "Acme",
  post: "Dark mode",
  status: "Planned",
  actor: "Sam",
};

export function isEmailTemplateKind(value: unknown): value is EmailTemplateKind {
  return typeof value === "string" && (EMAIL_TEMPLATE_KINDS as readonly string[]).includes(value);
}

export function unknownPlaceholders(kind: EmailTemplateKind, text: string): string[] {
  const allowed = EMAIL_TEMPLATE_INFO[kind].placeholders;
  const found = [...text.matchAll(/\{([a-z]+)\}/g)].map((match) => match[1] ?? "");
  return [...new Set(found.filter((name) => !allowed.includes(name)))];
}

export function fillTemplate(
  text: string,
  values: Record<string, string>,
  wrap: (value: string) => string = (value) => value,
  escape: (value: string) => string = (value) => value,
): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(/\{([a-z]+)\}/g)) {
    const name = match[1] ?? "";
    const index = match.index ?? 0;
    if (!(name in values)) continue;
    out += escape(text.slice(last, index)) + wrap(escape(values[name] ?? ""));
    last = index + match[0].length;
  }
  return out + escape(text.slice(last));
}
