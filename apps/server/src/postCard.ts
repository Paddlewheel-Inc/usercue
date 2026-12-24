import { stripHtml } from "@usercue/shared";
import satori from "satori";
import { db } from "./db";

export const POST_CARD_LIMIT = 2_000_000;

const VARIABLES = {
  title: { size: 64, weight: 600 },
  description: { size: 30, weight: 400 },
  status: { size: 28, weight: 600 },
  board: { size: 28, weight: 400 },
  author: { size: 28, weight: 400 },
  site: { size: 32, weight: 600 },
};

const ALIGN: Record<string, string> = { middle: "center", end: "flex-end" };

type Variable = keyof typeof VARIABLES;
export type PostCardValues = Record<Variable, string>;
type Fonts = Parameters<typeof satori>[1]["fonts"];

export const STARTER_POST_CARD = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#141210"/>
  <rect x="64" y="64" width="200" height="50" rx="25" fill="#ff2b87"/>
  <rect id="status" x="76" y="73" width="176" height="33" text-anchor="middle" fill="#ffffff"/>
  <rect id="board" x="280" y="73" width="856" height="33" fill="#a8a29e"/>
  <rect id="title" x="64" y="154" width="1072" height="156" fill="#f5f3f0"/>
  <rect id="description" x="64" y="332" width="1072" height="110" fill="#b8b2ac"/>
  <text x="64" y="555" font-family="Geist" font-size="28" fill="#a8a29e">by</text>
  <rect id="author" x="104" y="529" width="480" height="36" fill="#a8a29e"/>
  <rect id="site" x="600" y="527" width="486" height="40" text-anchor="end" fill="#f5f3f0"/>
  <rect x="1100" y="528" width="36" height="36" rx="9" fill="#ff2b87"/>
</svg>
`;

export function postCardProblem(svg: string): string | null {
  if (!/<svg[\s>]/i.test(svg)) return "That file is not an SVG image.";
  if (/<!(DOCTYPE|ENTITY)|<script|<foreignObject|@import/i.test(svg)) {
    return "Remove scripts, embedded pages and document types from the SVG.";
  }
  for (const match of svg.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const target = match[1] ?? match[2] ?? "";
    if (!target.startsWith("#") && !/^data:image\/(png|jpe?g|gif);base64,/i.test(target)) {
      return "Embed images inside the SVG instead of linking to them.";
    }
  }
  return null;
}

const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];

async function textBox(tag: string, name: Variable, value: string, fonts: Fonts, index: number) {
  const width = Math.round(Number(attribute(tag, "width")));
  const height = Math.round(Number(attribute(tag, "height")));
  if (!(width > 0 && height > 0 && width <= 2400 && height <= 1260)) return tag;
  const { size, weight } = VARIABLES[name];
  const fill = attribute(tag, "fill");
  const align = ALIGN[attribute(tag, "text-anchor") ?? ""] ?? "flex-start";
  const box = await satori(
    {
      type: "div",
      props: {
        style: {
          display: "flex",
          justifyContent: align,
          width,
          height,
          overflow: "hidden",
          fontFamily: "Geist",
          fontSize: Math.min(size, Math.floor(height * 0.8)),
          fontWeight: weight,
          lineHeight: 1.2,
          color: fill && /^#[0-9a-f]{3,8}$/i.test(fill) ? fill : "#ffffff",
        },
        children: value,
      },
    } as unknown as Parameters<typeof satori>[0],
    { width, height, fonts },
  );
  const x = Number(attribute(tag, "x")) || 0;
  const y = Number(attribute(tag, "y")) || 0;
  const placed = box
    .replaceAll("satori_", `satori${index}_`)
    .replace("<svg", `<svg x="${x}" y="${y}"`);
  const transform = attribute(tag, "transform");
  return transform ? `<g transform="${escapeXml(transform)}">${placed}</g>` : placed;
}

export async function fillPostCard(svg: string, values: PostCardValues, fonts: Fonts) {
  const names = Object.keys(VARIABLES).join("|");
  const written = svg.replace(new RegExp(`\\{(${names})\\}`, "g"), (_, name: Variable) =>
    escapeXml(values[name]),
  );
  const frames = new RegExp(`<rect\\b[^>]*?\\sid=["'](${names})(?:_\\d+)?["'][^>]*?/>`, "g");
  const boxes = await Promise.all(
    [...written.matchAll(frames)].slice(0, 12).map(async (match, index) => ({
      tag: match[0],
      box: await textBox(
        match[0],
        match[1] as Variable,
        values[match[1] as Variable],
        fonts,
        index,
      ),
    })),
  );
  return boxes.reduce((result, { tag, box }) => result.replace(tag, () => box), written);
}

export const plainDescription = (body: string) =>
  stripHtml(body).replace(/\s+/g, " ").trim().slice(0, 300);

const find = db.query<{ svg: string }>("SELECT svg FROM post_card_template WHERE id = 1");
const upsert = db.query(
  `INSERT INTO post_card_template (id, svg) VALUES (1, ?)
   ON CONFLICT (id) DO UPDATE SET svg = EXCLUDED.svg`,
);
const remove = db.query("DELETE FROM post_card_template WHERE id = 1");

export const postCardTemplate = async () => (await find.get())?.svg ?? null;
export const savePostCardTemplate = (svg: string) => upsert.run(svg);
export const resetPostCardTemplate = () => remove.run();
