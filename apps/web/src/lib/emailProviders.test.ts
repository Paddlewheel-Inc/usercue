import { describe, expect, test } from "bun:test";
import {
  EMAIL_PROVIDERS,
  emailProviderFor,
  keepsSmtpPassword,
  otherProviderOff,
  SMTP_PRESETS,
  sendingProvider,
  smtpFormFor,
  smtpPresetForHost,
  smtpProviderLabel,
} from "./emailProviders";

const settings = (
  postbound: { configured: boolean; enabled: boolean },
  smtp: { host: string | null; enabled: boolean },
) => ({ postbound, smtp });

describe("smtpPresetForHost", () => {
  test("knows each preset's own host", () => {
    for (const preset of SMTP_PRESETS) {
      expect(smtpPresetForHost(preset.host)).toBe(preset.id);
    }
  });

  test("knows the regional and paid-plan hosts", () => {
    expect(smtpPresetForHost("email-smtp.eu-west-2.amazonaws.com")).toBe("ses");
    expect(smtpPresetForHost("smtp.eu.mailgun.org")).toBe("mailgun");
    expect(smtpPresetForHost("smtppro.zoho.com")).toBe("zoho");
    expect(smtpPresetForHost("smtp.zoho.eu")).toBe("zoho");
    expect(smtpPresetForHost("mail-eu.smtp2go.com")).toBe("smtp2go");
    expect(smtpPresetForHost("SMTP.SendGrid.net")).toBe("sendgrid");
  });

  test("treats any other host as a custom SMTP server", () => {
    expect(smtpPresetForHost("smtp.example.com")).toBeNull();
    expect(smtpPresetForHost("email-smtp.amazonaws.com.example.com")).toBeNull();
    expect(smtpPresetForHost("")).toBeNull();
  });
});

describe("emailProviderFor", () => {
  test("shows the provider that sends email", () => {
    expect(
      emailProviderFor(
        settings({ configured: true, enabled: true }, { host: "smtp.sendgrid.net", enabled: true }),
      ),
    ).toBe("postbound");
    expect(
      emailProviderFor(
        settings({ configured: true, enabled: false }, { host: "smtp.resend.com", enabled: true }),
      ),
    ).toBe("resend");
    expect(
      emailProviderFor(
        settings(
          { configured: false, enabled: false },
          { host: "mail.example.com", enabled: true },
        ),
      ),
    ).toBe("smtp");
  });

  test("with nothing sending, shows what is set up, then Postbound", () => {
    expect(
      emailProviderFor(
        settings({ configured: false, enabled: false }, { host: "smtp.gmail.com", enabled: false }),
      ),
    ).toBe("gmail");
    expect(
      emailProviderFor(
        settings({ configured: true, enabled: false }, { host: null, enabled: false }),
      ),
    ).toBe("postbound");
    expect(
      emailProviderFor(
        settings({ configured: false, enabled: false }, { host: null, enabled: false }),
      ),
    ).toBe("postbound");
  });
});

describe("otherProviderOff", () => {
  test("turning one provider on turns the other off", () => {
    expect(otherProviderOff("smtp", true)).toEqual({ postboundEnabled: false });
    expect(otherProviderOff("postbound", true)).toEqual({ smtpEnabled: false });
  });

  test("turning one off leaves the other alone", () => {
    expect(otherProviderOff("smtp", false)).toEqual({});
    expect(otherProviderOff("postbound", false)).toEqual({});
  });
});

test("the dropdown lists Postbound first, the presets, then any other SMTP server", () => {
  expect(EMAIL_PROVIDERS[0]?.id).toBe("postbound");
  expect(EMAIL_PROVIDERS.at(-1)?.id).toBe("smtp");
  expect(EMAIL_PROVIDERS.slice(1, -1).map((provider) => provider.id)).toEqual(
    SMTP_PRESETS.map((preset) => preset.id),
  );
});

describe("smtpFormFor", () => {
  const saved = {
    host: "smtp.sendgrid.net",
    port: 2525,
    user: "apikey",
    secure: false,
    enabled: false,
  };

  test("keeps the saved settings for the provider they belong to", () => {
    expect(smtpFormFor(saved, "sendgrid")).toEqual(saved);
    expect(smtpFormFor({ ...saved, host: "mail.example.com", user: "me" }, "smtp")).toEqual({
      ...saved,
      host: "mail.example.com",
      user: "me",
    });
  });

  test("fills in a new provider's server, port and username, ready to send", () => {
    expect(smtpFormFor(saved, "resend")).toEqual({
      host: "smtp.resend.com",
      port: 587,
      user: "resend",
      secure: false,
      enabled: true,
    });
    expect(smtpFormFor(saved, "mailgun")).toEqual({
      host: "smtp.mailgun.org",
      port: 587,
      user: "",
      secure: false,
      enabled: true,
    });
  });

  test("starts another SMTP server blank", () => {
    expect(smtpFormFor(saved, "smtp")).toEqual({
      host: "",
      port: 587,
      user: "",
      secure: false,
      enabled: true,
    });
    expect(
      smtpFormFor({ host: null, port: 587, user: "", secure: false, enabled: false }, "smtp"),
    ).toEqual({ host: "", port: 587, user: "", secure: false, enabled: true });
  });
});

describe("keepsSmtpPassword", () => {
  const saved = { host: "smtp.sendgrid.net", user: "apikey", passConfigured: true };

  test("keeps the password while the host and username stay the same", () => {
    expect(keepsSmtpPassword(saved, { host: " smtp.sendgrid.net ", user: "apikey" })).toBe(true);
  });

  test("needs a new password when the host or username changes", () => {
    expect(keepsSmtpPassword(saved, { host: "smtp.mailgun.org", user: "apikey" })).toBe(false);
    expect(keepsSmtpPassword(saved, { host: "smtp.sendgrid.net", user: "someone" })).toBe(false);
    expect(keepsSmtpPassword({ ...saved, passConfigured: false }, saved)).toBe(false);
  });
});

describe("sendingProvider", () => {
  test("names the provider that sends email now", () => {
    expect(
      sendingProvider(
        settings({ configured: true, enabled: true }, { host: "smtp.resend.com", enabled: false }),
      ),
    ).toBe("Postbound");
    expect(
      sendingProvider(
        settings({ configured: true, enabled: false }, { host: "smtp.resend.com", enabled: true }),
      ),
    ).toBe("Resend");
    expect(
      sendingProvider(
        settings(
          { configured: false, enabled: false },
          { host: "mail.example.com", enabled: true },
        ),
      ),
    ).toBe("SMTP");
    expect(
      sendingProvider(
        settings({ configured: false, enabled: false }, { host: null, enabled: false }),
      ),
    ).toBeNull();
  });
});

describe("smtpProviderLabel", () => {
  test("names the service whose SMTP details are saved", () => {
    expect(smtpProviderLabel("smtp.sendgrid.net")).toBe("SendGrid");
    expect(smtpProviderLabel("mail.example.com")).toBe("SMTP");
    expect(smtpProviderLabel("  ")).toBeNull();
    expect(smtpProviderLabel(null)).toBeNull();
  });
});
