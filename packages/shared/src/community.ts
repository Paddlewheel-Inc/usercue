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
