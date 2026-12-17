function megabytes(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  const mb = value && Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 4000) : fallback;
  return Math.floor(mb * 1_000_000);
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://usercue:usercue@localhost:5432/usercue",
  dataDir: process.env.DATA_DIR ?? "data",
  controlDir: process.env.USERCUE_CONTROL_DIR ?? "",
  restoreMaxBytes: megabytes(process.env.RESTORE_MAX_MB, 2048),
  cookieSecure: process.env.COOKIE_SECURE === "true",
  liveUpdates: process.env.LIVE_UPDATES !== "false",
  production: process.env.NODE_ENV === "production",
  secretKey: process.env.SECRET_KEY ?? "",
  publicUrl: process.env.PUBLIC_URL ?? "",
  publicDomain: process.env.USERCUE_DOMAIN ?? "",
  siteUrl: process.env.USERCUE_SITE_URL ?? "",
  postboundApiKey: process.env.POSTBOUND_API_KEY ?? "",
  postboundFrom: process.env.POSTBOUND_FROM ?? "",
  smtpHost: process.env.SMTP_HOST ?? "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  smtpFrom: process.env.SMTP_FROM ?? process.env.POSTBOUND_FROM ?? "",
  smtpSecure: process.env.SMTP_SECURE === "true",
  recaptchaSiteKey: process.env.RECAPTCHA_SITE_KEY || process.env.VITE_RECAPTCHA_SITE_KEY || "",
  recaptchaSecretKey: process.env.RECAPTCHA_SECRET_KEY ?? "",
  hcaptchaSiteKey: process.env.HCAPTCHA_SITE_KEY ?? "",
  hcaptchaSecretKey: process.env.HCAPTCHA_SECRET_KEY ?? "",
  captchaProvider: (process.env.CAPTCHA_PROVIDER ?? "").trim().toLowerCase(),
  captchaActions: (process.env.CAPTCHA_ACTIONS || process.env.RECAPTCHA_ACTIONS || "")
    .split(",")
    .map((action) => action.trim())
    .filter(Boolean),
};
