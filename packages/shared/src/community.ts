export const REPORT_REASONS = ["spam", "abuse", "off_topic", "inappropriate", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam or advertising",
  abuse: "Harassment or abuse",
  off_topic: "Off topic",
  inappropriate: "Inappropriate content",
  other: "Something else",
};

export const REPORT_LIMITS = { details: 500 } as const;

export const PIN_LIMIT = 5;

export const GUIDELINES_LIMIT = 4000;

export const AUTO_ARCHIVE_MAX_DAYS = 3650;

export const BIO_LIMIT = 190;

export function normalizeBio(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const COOLDOWN_MAX_SECONDS = 86_400;
export const COOLDOWN_CHOICES = [0, 10, 30, 60, 300, 600, 1800, 3600, 86_400] as const;
export const COOLDOWN_CODE = "cooldown";

export function formatWait(seconds: number): string {
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  if (seconds < 60) return unit(Math.max(1, Math.ceil(seconds)), "second");
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.ceil(seconds / 3600);
  if (hours < 24) return unit(hours, "hour");
  return unit(Math.ceil(seconds / 86_400), "day");
}
