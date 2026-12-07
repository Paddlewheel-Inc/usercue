import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { db } from "./db";
import { uploadsDir } from "./routes/uploads";

export const APP_ICON_SIZES = [180, 192, 512] as const;
export type AppIconSize = (typeof APP_ICON_SIZES)[number];
export const APP_ICON_MIN = 192;
export const APP_ICON_MAX = 4096;

const DEFAULT_ICONS: Record<AppIconSize, string> = {
  180: "/apple-touch-icon.png",
  192: "/pwa-192x192.png",
  512: "/pwa-512x512.png",
};

const PNG_FILE = /^\/api\/uploads\/([A-Za-z0-9_-]+\.png)$/;
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const iconRow = db.query<{ pwa_icon_url: string }>(
  "SELECT pwa_icon_url FROM workspace WHERE id = 1",
);
const setIcon = db.query("UPDATE workspace SET pwa_icon_url = ? WHERE id = 1");

export function isAppIconSize(value: number): value is AppIconSize {
  return (APP_ICON_SIZES as readonly number[]).includes(value);
}

export function defaultAppIcon(size: AppIconSize): string {
  return DEFAULT_ICONS[size];
}

export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (!SIGNATURE.every((value, index) => bytes[index] === value)) return null;
  const chunk = String.fromCharCode(bytes[12] ?? 0, bytes[13] ?? 0, bytes[14] ?? 0, bytes[15] ?? 0);
  if (chunk !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function uploadPath(url: string): string | null {
  const name = PNG_FILE.exec(url)?.[1];
  return name ? join(uploadsDir(), name) : null;
}

export async function checkAppIcon(url: string): Promise<string | null> {
  const path = uploadPath(url);
  if (!path) return "Upload a PNG image.";
  const file = Bun.file(path);
  if (!(await file.exists())) return "That image could not be found. Upload it again.";
  const size = pngSize(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
  if (!size) return "That file is not a valid PNG image.";
  if (size.width !== size.height) return "Use a square image.";
  if (size.width < APP_ICON_MIN) {
    return `Use an image at least ${APP_ICON_MIN} by ${APP_ICON_MIN} pixels.`;
  }
  if (size.width > APP_ICON_MAX) {
    return `Use an image no larger than ${APP_ICON_MAX} by ${APP_ICON_MAX} pixels.`;
  }
  return null;
}

export async function appIconUrl(): Promise<string | null> {
  return (await iconRow.get())?.pwa_icon_url.trim() || null;
}

export async function saveAppIcon(url: string) {
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await setIcon.run(url);
}

export function appIconVersion(url: string): string {
  return (PNG_FILE.exec(url)?.[1] ?? "").replace(/\.png$/, "").slice(0, 12);
}

const rendered = new Map<string, Uint8Array>();

export async function renderAppIcon(url: string, size: AppIconSize): Promise<Uint8Array | null> {
  const key = `${url}:${size}`;
  const hit = rendered.get(key);
  if (hit) return hit;
  const path = uploadPath(url);
  if (!path) return null;
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><image width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,${data}"/></svg>`;
  const png = new Uint8Array(
    new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng(),
  );
  rendered.set(key, png);
  if (rendered.size > 24) {
    const oldest = rendered.keys().next().value;
    if (oldest !== undefined) rendered.delete(oldest);
  }
  return png;
}

export async function webManifest(branding: { name: string; description: string }) {
  const custom = await appIconUrl();
  const version = custom ? `?v=${appIconVersion(custom)}` : "";
  const icons = custom
    ? [
        { src: `/api/customize/app-icon/192.png${version}`, sizes: "192x192", type: "image/png" },
        { src: `/api/customize/app-icon/512.png${version}`, sizes: "512x512", type: "image/png" },
      ]
    : [
        { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
        { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
        {
          src: "/maskable-512x512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ];
  return {
    name: branding.name,
    short_name: branding.name,
    description: branding.description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f3efe8",
    theme_color: "#050403",
    lang: "en",
    icons,
  };
}
