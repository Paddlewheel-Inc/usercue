import { isSeasonalTheme, type SeasonalTheme } from "@usercue/shared";
import { db } from "./db";
import { planAllows } from "./entitlements";

const brandingRow = db.query<{ hide_branding: number }>(
  "SELECT hide_branding FROM workspace WHERE id = 1",
);
const setBranding = db.query("UPDATE workspace SET hide_branding = ? WHERE id = 1");

export async function brandingState() {
  const allowed = await planAllows("hideBranding");
  const requested = ((await brandingRow.get())?.hide_branding ?? 0) === 1;
  return { allowed, requested, hidden: allowed && requested };
}

export async function brandingHidden(): Promise<boolean> {
  return (await brandingState()).hidden;
}

export async function saveBrandingHidden(hidden: boolean): Promise<boolean> {
  if (hidden && !(await planAllows("hideBranding"))) return false;
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await setBranding.run(hidden ? 1 : 0);
  return true;
}

const cssRow = db.query<{ custom_css: string }>("SELECT custom_css FROM workspace WHERE id = 1");
const setCss = db.query("UPDATE workspace SET custom_css = ? WHERE id = 1");

export function cssVersion(css: string): string {
  return new Bun.CryptoHasher("sha256").update(css).digest("hex").slice(0, 16);
}

export async function customCssState() {
  const allowed = await planAllows("customCss");
  const css = (await cssRow.get())?.custom_css ?? "";
  const active = allowed && css.trim() !== "";
  return { allowed, css, active, version: active ? cssVersion(css) : null };
}

export async function saveCustomCss(css: string): Promise<boolean> {
  if (css.trim() && !(await planAllows("customCss"))) return false;
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await setCss.run(css);
  return true;
}

const seasonRow = db.query<{
  seasonal_theme: string;
  seasonal_hats: number;
  seasonal_effects: number;
}>("SELECT seasonal_theme, seasonal_hats, seasonal_effects FROM workspace WHERE id = 1");
const setSeason = db.query(
  "UPDATE workspace SET seasonal_theme = ?, seasonal_hats = ?, seasonal_effects = ? WHERE id = 1",
);

export interface SeasonalSettings {
  theme: SeasonalTheme;
  hats: boolean;
  effects: boolean;
}

export async function seasonalTheme(): Promise<SeasonalSettings> {
  const row = await seasonRow.get();
  return {
    theme: isSeasonalTheme(row?.seasonal_theme) ? row.seasonal_theme : "off",
    hats: (row?.seasonal_hats ?? 1) === 1,
    effects: (row?.seasonal_effects ?? 1) === 1,
  };
}

export async function saveSeasonalTheme(settings: SeasonalSettings) {
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await setSeason.run(settings.theme, settings.hats ? 1 : 0, settings.effects ? 1 : 0);
  return seasonalTheme();
}
