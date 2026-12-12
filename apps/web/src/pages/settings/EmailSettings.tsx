import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { confirmChange, emailDeliveryChange, emailProviderSwitch } from "../../lib/confirmChange";
import {
  EMAIL_PROVIDERS,
  type EmailProviderId,
  emailProviderFor,
  keepsSmtpPassword,
  otherProviderOff,
  SMTP_PRESETS,
  type SmtpPresetId,
  sendingProvider,
  smtpFormFor,
  smtpPresetForHost,
} from "../../lib/emailProviders";
import { timeAgo } from "../../lib/format";
import { useMe, useSaveSettings, useSettings, useTestEmail } from "../../lib/queries";

export function EmailSettings() {
  const { data } = useSettings();
  return (
    <div className="flex flex-col gap-6">
      <SectionHead title="Email delivery">
        Staff invites, the weekly digest, and shipped alerts go out by email. Choose the provider
        that sends it. Only one sends at a time.
      </SectionHead>
      {data && <EmailDelivery initial={emailProviderFor(data)} />}
      <TestEmail />
    </div>
  );
}

function EmailDelivery({ initial }: { initial: EmailProviderId }) {
  const [provider, setProvider] = useState(initial);
  return (
    <div className="flex flex-col gap-3">
      <div className="w-64">
        <Select
          label="Email provider"
          value={provider}
          options={EMAIL_PROVIDERS.map(({ id, label }) => ({ value: id, label }))}
          onChange={setProvider}
        />
      </div>
      {provider === "postbound" ? (
        <PostboundSettings />
      ) : (
        <SmtpSettings key={provider} provider={provider} onSaved={setProvider} />
      )}
    </div>
  );
}

function PostboundSettings() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const [from, setFrom] = useState(data?.postbound.from ?? "");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(Boolean(data?.postbound.enabled));

  useEffect(() => {
    if (!data) return;
    setFrom(data.postbound.from ?? "");
    setApiKey("");
    setEnabled(data.postbound.enabled);
  }, [data?.postbound]);

  if (!data) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    const ask =
      emailDeliveryChange("Postbound", data.postbound.enabled, enabled) ??
      (enabled ? emailProviderSwitch(sendingProvider(data), "Postbound", false) : null);
    if (!(await confirmChange(ask))) return;
    save.mutate(
      {
        postboundFrom: from,
        postboundApiKey: apiKey.trim() || undefined,
        postboundEnabled: enabled,
        ...otherProviderOff("postbound", enabled),
      },
      {
        onSuccess: () => toast({ message: "Postbound settings saved." }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-[12px] text-muted">
        Add a Postbound API key and a from address. The key is hashed and encrypted. We never show
        it again.
      </p>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">From email</span>
        <input
          className="input"
          type="text"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          placeholder="UserCue <noreply@yourdomain.com>"
          autoComplete="off"
        />
        {!data.postbound.fromReady && (
          <span className="px-1 text-[11px] text-muted">
            Required before Postbound can send or receive email.
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">API key</span>
        <input
          className="input"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={
            data.postbound.keyHash || data.postbound.fromEnv
              ? "Leave blank to keep the current key"
              : "pb_…"
          }
        />
        {!data.postbound.keyReady && (
          <span className="px-1 text-[11px] text-muted">
            No key saved yet. Add a pb_… key with full access.
          </span>
        )}
        {!data.postbound.keyHash && data.postbound.fromEnv && (
          <span className="px-1 text-[11px] text-faint">Using the key from the environment.</span>
        )}
      </label>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Send email with Postbound
      </Checkbox>
      <div className="flex items-center gap-2">
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function SmtpSettings({
  provider,
  onSaved,
}: {
  provider: SmtpPresetId | "smtp";
  onSaved: (provider: SmtpPresetId | "smtp") => void;
}) {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const preset = SMTP_PRESETS.find((item) => item.id === provider);
  const name = preset?.label ?? "SMTP";
  const form = data ? smtpFormFor(data.smtp, provider) : null;
  const [host, setHost] = useState(form?.host ?? "");
  const [port, setPort] = useState(String(form?.port ?? 587));
  const [user, setUser] = useState(form?.user ?? "");
  const [password, setPassword] = useState("");
  const [from, setFrom] = useState(data?.smtp.from ?? "");
  const [secure, setSecure] = useState(Boolean(form?.secure));
  const [enabled, setEnabled] = useState(Boolean(form?.enabled));

  useEffect(() => {
    if (!data) return;
    const next = smtpFormFor(data.smtp, provider);
    setHost(next.host);
    setPort(String(next.port));
    setUser(next.user);
    setPassword("");
    setFrom(data.smtp.from ?? "");
    setSecure(next.secure);
    setEnabled(next.enabled);
  }, [data?.smtp, provider]);

  if (!data) return null;
  const keeps = keepsSmtpPassword(data.smtp, { host, user });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    const sending = sendingProvider(data);
    const ask =
      emailDeliveryChange(name, data.smtp.enabled, enabled) ??
      (enabled ? emailProviderSwitch(sending, name, sending !== "Postbound") : null);
    if (!(await confirmChange(ask))) return;
    save.mutate(
      {
        smtpHost: host,
        smtpPort: Number(port),
        smtpUser: user,
        smtpPass: password.trim() || undefined,
        smtpFrom: from,
        smtpSecure: secure,
        smtpEnabled: enabled,
        ...otherProviderOff("smtp", enabled),
      },
      {
        onSuccess: () => {
          toast({ message: `${name} settings saved.` });
          onSaved(smtpPresetForHost(host) ?? "smtp");
        },
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-[12px] text-muted">
        {preset?.hint ?? "Use your own SMTP server."} The password is encrypted and never shown
        again.
      </p>
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Host</span>
          <input
            className="input"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="smtp.example.com"
            autoComplete="off"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Port</span>
          <input
            className="input"
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
            required
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Username</span>
        <input
          className="input"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          autoComplete="off"
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Password</span>
        <input
          className="input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={keeps ? "Leave blank to keep the current password" : "SMTP password"}
          required={!keeps && Boolean(user.trim())}
        />
        {!data.smtp.passConfigured && data.smtp.fromEnv && (
          <span className="px-1 text-[11px] text-faint">
            Using SMTP credentials from the environment.
          </span>
        )}
        {data.smtp.passConfigured && (
          <span className="px-1 text-[11px] text-faint">
            Changing the server or username clears the saved password.
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">From email</span>
        <input
          className="input"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          placeholder="UserCue <noreply@yourdomain.com>"
          autoComplete="off"
          required={Boolean(host.trim())}
        />
      </label>
      <Checkbox checked={secure} onChange={setSecure}>
        Use a secure connection
      </Checkbox>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Send email with {name}
      </Checkbox>
      <div className="flex items-center gap-2">
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function TestEmail() {
  const { data: me } = useMe();
  const { data } = useSettings();
  const test = useTestEmail();
  const toast = useToast();

  if (!data) return null;
  const last = data.emailTest;

  function send() {
    test.mutate(undefined, {
      onSuccess: () => toast({ message: `Test email sent to ${me?.user?.email}.` }),
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionHead title="Test email">
        Send a test message to {me?.user?.email || "your account email"} using the email provider
        that is turned on.
      </SectionHead>
      {!data.postbound.enabled && !data.smtp.enabled && (
        <p className="px-1 text-[12px] text-muted">Turn on an email provider first.</p>
      )}
      {last && (
        <p className="flex items-start gap-2 px-1 text-[12px] leading-5 text-muted">
          <span
            aria-hidden
            className={`mt-1.5 size-1.5 shrink-0 rounded-full ${
              last.ok ? "bg-emerald-500" : "bg-rose-500"
            }`}
          />
          {last.ok
            ? `Sent to ${last.to} ${timeAgo(last.at)}.`
            : `Failed: ${last.message} ${timeAgo(last.at)}.`}
        </p>
      )}
      <div className="flex items-center gap-2">
        <ErrorText error={test.error} />
        <div className="flex-1" />
        <button
          type="button"
          className="btn-primary"
          disabled={
            test.isPending || !me?.user?.email || (!data.postbound.enabled && !data.smtp.enabled)
          }
          onClick={send}
        >
          {test.isPending ? "Sending…" : "Send test email"}
        </button>
      </div>
    </div>
  );
}
