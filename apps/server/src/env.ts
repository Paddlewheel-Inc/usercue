export const env = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://usercue:usercue@localhost:5432/usercue",
  dataDir: process.env.DATA_DIR ?? "data",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  production: process.env.NODE_ENV === "production",
  secretKey: process.env.SECRET_KEY ?? "",
  publicUrl: process.env.PUBLIC_URL ?? "",
  postboundApiKey: process.env.POSTBOUND_API_KEY ?? "",
  postboundFrom: process.env.POSTBOUND_FROM ?? "",
  smtpHost: process.env.SMTP_HOST ?? "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  smtpFrom: process.env.SMTP_FROM ?? process.env.POSTBOUND_FROM ?? "",
  smtpSecure: process.env.SMTP_SECURE === "true",
  captchaType: process.env.CAPTCHA_TYPE ?? "none",
  recaptchaSiteKey: process.env.RECAPTCHA_SITE_KEY ?? "",
  recaptchaSecretKey: process.env.RECAPTCHA_SECRET_KEY ?? "",
  captchaActions: (process.env.CAPTCHA_ACTIONS ?? "")
    .split(",")
    .map((action) => action.trim())
    .filter(Boolean),
};
