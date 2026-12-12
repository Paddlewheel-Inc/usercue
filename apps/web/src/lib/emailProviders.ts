export type SmtpPreset = {
  id: string;
  label: string;
  host: string;
  port: number;
  user?: string;
  hosts: RegExp;
  hint: string;
};

export const SMTP_PRESETS = [
  {
    id: "sendgrid",
    label: "SendGrid",
    host: "smtp.sendgrid.net",
    port: 587,
    user: "apikey",
    hosts: /^smtp(\.eu)?\.sendgrid\.net$/,
    hint: "The username is apikey. Use an API key with Mail Send access as the password. SendGrid only sends from a verified sender.",
  },
  {
    id: "mailgun",
    label: "Mailgun",
    host: "smtp.mailgun.org",
    port: 587,
    hosts: /^smtp(\.eu|\.au)?\.mailgun\.org$/,
    hint: "Use the SMTP login and password from your domain's SMTP credentials in Mailgun, not your account password. For the EU region, change the host to smtp.eu.mailgun.org.",
  },
  {
    id: "ses",
    label: "Amazon SES",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    hosts: /^email-smtp(-fips)?\.[a-z0-9-]+\.(amazonaws\.com|api\.aws)$/,
    hint: "Change us-east-1 in the host to your SES region. Use SES SMTP credentials, which aren't the same as your AWS access keys. SES only sends from a verified identity.",
  },
  {
    id: "postmark",
    label: "Postmark",
    host: "smtp.postmarkapp.com",
    port: 587,
    hosts: /^smtp(-broadcasts)?\.postmarkapp\.com$/,
    hint: "Use your server API token as both the username and the password. Turn on SMTP in the server's settings in Postmark first.",
  },
  {
    id: "brevo",
    label: "Brevo",
    host: "smtp-relay.brevo.com",
    port: 587,
    hosts: /^smtp-relay\.brevo\.com$/,
    hint: "Use the SMTP login from SMTP & API in Brevo, and an SMTP key as the password. An API key won't work.",
  },
  {
    id: "resend",
    label: "Resend",
    host: "smtp.resend.com",
    port: 587,
    user: "resend",
    hosts: /^smtp\.resend\.com$/,
    hint: "The username is resend. Use an API key as the password. Resend only sends from a verified domain.",
  },
  {
    id: "mailjet",
    label: "Mailjet",
    host: "in-v3.mailjet.com",
    port: 587,
    hosts: /^in-v3\.mailjet\.com$/,
    hint: "Use your API key as the username and your secret key as the password.",
  },
  {
    id: "smtp2go",
    label: "SMTP2GO",
    host: "mail.smtp2go.com",
    port: 587,
    hosts: /^mail(-[a-z0-9]+)?\.smtp2go\.com$/,
    hint: "Use an SMTP user from Sending, SMTP Users in SMTP2GO, not your account login.",
  },
  {
    id: "gmail",
    label: "Gmail or Google Workspace",
    host: "smtp.gmail.com",
    port: 587,
    hosts: /^smtp\.gmail\.com$/,
    hint: "Use your full email address as the username and an app password as the password. App passwords need 2-Step Verification on the account.",
  },
  {
    id: "zoho",
    label: "Zoho Mail",
    host: "smtp.zoho.com",
    port: 587,
    hosts: /^smtp(pro)?\.zoho\.[a-z.]+$/,
    hint: "Paid Zoho organisations use smtppro.zoho.com. Accounts outside the US use their region's host, such as smtp.zoho.eu, and Zoho shows yours under Settings, Mail Accounts. Use your full email address as the username, and an app-specific password if two-factor sign-in is on. Send from that address or one of its aliases.",
  },
] as const satisfies readonly SmtpPreset[];

export type SmtpPresetId = (typeof SMTP_PRESETS)[number]["id"];
export type EmailProviderId = "postbound" | SmtpPresetId | "smtp";

export const EMAIL_PROVIDERS: readonly { id: EmailProviderId; label: string }[] = [
  { id: "postbound", label: "Postbound" },
  ...SMTP_PRESETS.map(({ id, label }) => ({ id, label })),
  { id: "smtp", label: "Other SMTP server" },
];

export function smtpPresetForHost(host: string): SmtpPresetId | null {
  const name = host.trim().toLowerCase();
  return SMTP_PRESETS.find((preset) => preset.hosts.test(name))?.id ?? null;
}

export function emailProviderFor(settings: {
  postbound: { configured: boolean; enabled: boolean };
  smtp: { host: string | null; enabled: boolean };
}): EmailProviderId {
  const smtp = settings.smtp.host ? (smtpPresetForHost(settings.smtp.host) ?? "smtp") : null;
  if (settings.postbound.enabled) return "postbound";
  if (settings.smtp.enabled && smtp) return smtp;
  if (smtp) return smtp;
  return "postbound";
}

export function otherProviderOff(
  saving: "postbound" | "smtp",
  enabled: boolean,
): { postboundEnabled?: false; smtpEnabled?: false } {
  if (!enabled) return {};
  return saving === "smtp" ? { postboundEnabled: false } : { smtpEnabled: false };
}

export type SmtpForm = {
  host: string;
  port: number;
  user: string;
  secure: boolean;
  enabled: boolean;
};

export function smtpFormFor(
  saved: Omit<SmtpForm, "host"> & { host: string | null },
  provider: SmtpPresetId | "smtp",
): SmtpForm {
  const savedProvider = saved.host ? (smtpPresetForHost(saved.host) ?? "smtp") : null;
  if (savedProvider === provider) return { ...saved, host: saved.host ?? "" };
  const preset = SMTP_PRESETS.find((item) => item.id === provider);
  return {
    host: preset?.host ?? "",
    port: preset?.port ?? 587,
    user: preset && "user" in preset ? preset.user : "",
    secure: false,
    enabled: true,
  };
}

export function keepsSmtpPassword(
  saved: { host: string | null; user: string; passConfigured: boolean },
  form: { host: string; user: string },
): boolean {
  return (
    saved.passConfigured &&
    form.host.trim() === (saved.host ?? "").trim() &&
    form.user.trim() === saved.user.trim()
  );
}

export function smtpProviderLabel(host: string | null): string | null {
  if (!host?.trim()) return null;
  return SMTP_PRESETS.find((item) => item.id === smtpPresetForHost(host))?.label ?? "SMTP";
}

export function sendingProvider(settings: {
  postbound: { enabled: boolean };
  smtp: { host: string | null; enabled: boolean };
}): string | null {
  if (settings.postbound.enabled) return "Postbound";
  if (!settings.smtp.enabled) return null;
  return smtpProviderLabel(settings.smtp.host) ?? "SMTP";
}
