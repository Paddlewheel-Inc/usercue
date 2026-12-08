import { describe, expect, test } from "bun:test";
import { activeSeason, easterSunday, isSeasonalTheme, seasonOn } from "./seasons";

const day = (text: string) => {
  const [year, month, date] = text.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1, 12);
};
const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

describe("seasons", () => {
  test("finds Easter Sunday", () => {
    expect(iso(easterSunday(2024))).toBe("2024-03-31");
    expect(iso(easterSunday(2025))).toBe("2025-04-20");
    expect(iso(easterSunday(2026))).toBe("2026-04-05");
    expect(iso(easterSunday(2027))).toBe("2027-03-28");
    expect(iso(easterSunday(2038))).toBe("2038-04-25");
  });

  test("picks the season by date", () => {
    expect(seasonOn(day("2026-12-01"))).toBe("christmas");
    expect(seasonOn(day("2026-12-31"))).toBe("christmas");
    expect(seasonOn(day("2027-01-01"))).toBeNull();
    expect(seasonOn(day("2026-10-14"))).toBeNull();
    expect(seasonOn(day("2026-10-15"))).toBe("halloween");
    expect(seasonOn(day("2026-10-31"))).toBe("halloween");
    expect(seasonOn(day("2026-11-01"))).toBeNull();
    expect(seasonOn(day("2026-03-28"))).toBeNull();
    expect(seasonOn(day("2026-03-29"))).toBe("easter");
    expect(seasonOn(day("2026-04-06"))).toBe("easter");
    expect(seasonOn(day("2026-04-07"))).toBeNull();
    expect(seasonOn(day("2026-07-04"))).toBeNull();
  });

  test("keeps Easter's edge days when the clocks change", () => {
    const zone = process.env.TZ;
    try {
      for (const tz of ["Australia/Sydney", "America/Santiago"]) {
        process.env.TZ = tz;
        expect(seasonOn(new Date(2026, 2, 29, 12))).toBe("easter");
        expect(seasonOn(new Date(2026, 3, 6, 12))).toBe("easter");
      }
    } finally {
      process.env.TZ = zone;
    }
  });

  test("turns the setting into a season", () => {
    expect(activeSeason("off", day("2026-12-25"))).toBeNull();
    expect(activeSeason("auto", day("2026-12-25"))).toBe("christmas");
    expect(activeSeason("auto", day("2026-07-04"))).toBeNull();
    expect(activeSeason("halloween", day("2026-07-04"))).toBe("halloween");
    expect(isSeasonalTheme("easter")).toBe(true);
    expect(isSeasonalTheme("summer")).toBe(false);
  });
});
