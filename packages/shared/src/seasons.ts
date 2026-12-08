export const SEASONAL_THEMES = ["off", "auto", "christmas", "halloween", "easter"] as const;
export type SeasonalTheme = (typeof SEASONAL_THEMES)[number];
export type Season = Exclude<SeasonalTheme, "off" | "auto">;

export const SEASON_LABELS: Record<SeasonalTheme, string> = {
  off: "Off",
  auto: "Automatic",
  christmas: "Christmas",
  halloween: "Halloween",
  easter: "Easter",
};

export function isSeasonalTheme(value: unknown): value is SeasonalTheme {
  return typeof value === "string" && (SEASONAL_THEMES as readonly string[]).includes(value);
}

export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function seasonOn(date: Date): Season | null {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 11) return "christmas";
  if (month === 9 && day >= 15) return "halloween";
  const year = date.getFullYear();
  const easter = easterSunday(year);
  const palmSunday = new Date(year, easter.getMonth(), easter.getDate() - 7).getTime();
  const easterMonday = new Date(year, easter.getMonth(), easter.getDate() + 1).getTime();
  const today = startOfDay(date);
  if (today >= palmSunday && today <= easterMonday) return "easter";
  return null;
}

export function activeSeason(theme: SeasonalTheme, date: Date = new Date()): Season | null {
  if (theme === "off") return null;
  if (theme === "auto") return seasonOn(date);
  return theme;
}
