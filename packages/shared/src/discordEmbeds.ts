import { unsupportedPlaceholders } from "./template";

export const DISCORD_EMBED_KINDS = ["suggestion", "changelog"] as const;
export type DiscordEmbedKind = (typeof DISCORD_EMBED_KINDS)[number];
export const DISCORD_EMBED_TEXT_FIELDS = ["title", "description", "author", "footer"] as const;
export type DiscordEmbedTextField = (typeof DISCORD_EMBED_TEXT_FIELDS)[number];

export interface DiscordEmbedTemplate {
  title: string;
  description: string;
  author: string;
  footer: string;
  color: string;
  fields: boolean;
  image: boolean;
}

export const DISCORD_EMBED_LIMITS: Record<DiscordEmbedTextField, number> = {
  title: 200,
  description: 1000,
  author: 200,
  footer: 200,
};

export const DISCORD_PLACEHOLDER_LABELS: Record<string, string> = {
  title: "Title",
  body: "Text",
  author: "Author",
  board: "Board",
  status: "Status",
  votes: "Vote count",
  contributors: "Contributors",
  site: "Workspace name",
};

export const DISCORD_EMBED_INFO: Record<
  DiscordEmbedKind,
  {
    label: string;
    when: string;
    placeholders: readonly string[];
    colorLabel: string;
    fieldsLabel: string;
    imageLabel: string;
    defaults: DiscordEmbedTemplate;
    sample: Record<string, string>;
  }
> = {
  suggestion: {
    label: "Suggestions",
    when: "Posted for new suggestions and updated when their status changes or someone comments.",
    placeholders: ["title", "body", "author", "board", "status", "votes", "site"],
    colorLabel: "Use the status colour",
    fieldsLabel: "Show the board, status, and votes",
    imageLabel: "Show the first image from the post",
    defaults: {
      title: "{title}",
      description: "{body}",
      author: "Posted by {author}",
      footer: "",
      color: "",
      fields: true,
      image: true,
    },
    sample: {
      title: "Dark mode",
      body: "A darker theme for late nights, so the board is easier on the eyes.",
      author: "Sam",
      board: "Ideas",
      status: "Planned",
      votes: "12 votes",
      site: "Acme",
    },
  },
  changelog: {
    label: "Changelog updates",
    when: "Posted when a changelog update is published, and edited when it changes.",
    placeholders: ["title", "body", "author", "contributors", "site"],
    colorLabel: "Use the accent colour",
    fieldsLabel: "Show contributors",
    imageLabel: "Show the first image from the update",
    defaults: {
      title: "{title}",
      description: "{body}",
      author: "Posted by {author}",
      footer: "",
      color: "",
      fields: true,
      image: true,
    },
    sample: {
      title: "December update",
      body: "New: Dark mode is here.\nFixed: Search finds tags again.",
      author: "Sam",
      contributors: "Alex, Jo",
      site: "Acme",
    },
  },
};

export function unknownEmbedPlaceholders(kind: DiscordEmbedKind, text: string): string[] {
  return unsupportedPlaceholders(DISCORD_EMBED_INFO[kind].placeholders, text);
}
