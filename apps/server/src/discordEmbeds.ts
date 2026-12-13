import {
  DISCORD_EMBED_INFO,
  DISCORD_EMBED_KINDS,
  type DiscordEmbedKind,
  type DiscordEmbedTemplate,
  fillTemplate,
} from "@usercue/shared";
import { db } from "./db";

interface EmbedRow {
  kind: string;
  title: string;
  description: string;
  author: string;
  footer: string;
  color: string;
  show_fields: number;
  show_image: number;
}

const readOne = db.query<EmbedRow>("SELECT * FROM discord_embeds WHERE kind = ?");
const readAll = db.query<EmbedRow>("SELECT * FROM discord_embeds");
const upsert = db.query(
  `INSERT INTO discord_embeds (kind, title, description, author, footer, color, show_fields, show_image)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT (kind) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description,
     author = EXCLUDED.author, footer = EXCLUDED.footer, color = EXCLUDED.color,
     show_fields = EXCLUDED.show_fields, show_image = EXCLUDED.show_image`,
);
const remove = db.query("DELETE FROM discord_embeds WHERE kind = ?");

function fromRow(kind: DiscordEmbedKind, row: EmbedRow | null | undefined) {
  if (!row) return { template: { ...DISCORD_EMBED_INFO[kind].defaults }, custom: false };
  return {
    template: {
      title: row.title,
      description: row.description,
      author: row.author,
      footer: row.footer,
      color: /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : "",
      fields: row.show_fields === 1,
      image: row.show_image === 1,
    },
    custom: true,
  };
}

export async function embedTemplate(kind: DiscordEmbedKind) {
  return fromRow(kind, await readOne.get(kind));
}

export async function embedTemplates() {
  const rows = await readAll.all();
  return Object.fromEntries(
    DISCORD_EMBED_KINDS.map((kind) => [
      kind,
      fromRow(
        kind,
        rows.find((row) => row.kind === kind),
      ),
    ]),
  ) as Record<DiscordEmbedKind, { template: DiscordEmbedTemplate; custom: boolean }>;
}

export async function saveEmbedTemplate(kind: DiscordEmbedKind, template: DiscordEmbedTemplate) {
  await upsert.run(
    kind,
    template.title,
    template.description,
    template.author,
    template.footer,
    template.color.toLowerCase(),
    template.fields ? 1 : 0,
    template.image ? 1 : 0,
  );
}

export async function resetEmbedTemplate(kind: DiscordEmbedKind) {
  await remove.run(kind);
}

export function fillEmbed(text: string, values: Record<string, string>, limit: number): string {
  const filled = fillTemplate(text, values).trim();
  return filled.length > limit ? `${filled.slice(0, limit - 1)}…` : filled;
}

export const embedColor = (hex: string) => Number.parseInt(hex.slice(1), 16);
