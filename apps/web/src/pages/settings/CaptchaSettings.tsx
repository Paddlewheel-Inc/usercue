import {
  CAPTCHA_ACTION_LABELS,
  CAPTCHA_ACTIONS,
  CAPTCHA_PROVIDER_LABELS,
  CAPTCHA_PROVIDERS,
  type CaptchaAction,
  type CaptchaKeyedProvider,
  type CaptchaProvider,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { useSaveSettings, useSettings } from "../../lib/queries";

const HINTS: Record<CaptchaAction, string> = {
  posts: "Before someone shares a suggestion",
  comments: "Before someone leaves a comment or reply",
  login: "Before password sign-in or continuing with a connected account",
  setup: "Before creating the workspace or accepting a staff invitation",
};

function patchFor(action: CaptchaAction, value: boolean) {
  if (action === "posts") return { captchaPosts: value };
  if (action === "comments") return { captchaComments: value };
  if (action === "login") return { captchaLogin: value };
  return { captchaSetup: value };
}

function patchKeys(provider: CaptchaKeyedProvider, siteKey: string, secret: string | undefined) {
  return provider === "hcaptcha"
    ? { hcaptchaSiteKey: siteKey, hcaptchaSecret: secret }
    : { recaptchaSiteKey: siteKey, recaptchaSecret: secret };
}

function AltchaCard() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  if (!data) return null;
  const captcha = data.captcha;
  const active = captcha.provider === "altcha";
  const canChoose = !active && !captcha.providerFromEnv;

  function choose() {
    save.mutate(
      { captchaProvider: "altcha" },
      {
        onSuccess: () => toast({ message: `Captchas now use ${CAPTCHA_PROVIDER_LABELS.altcha}.` }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <p className="min-w-0 text-[11px] text-faint">Built in, no keys needed</p>
        <span className={`shrink-0 text-[11px] ${active ? "text-fg" : "text-muted"}`}>
          {active ? "In use" : "Ready"}
        </span>
      </div>
      <p className="text-[12px] text-muted">
        A privacy-friendly proof-of-work check. The browser solves a small puzzle and this server
        verifies it, so nothing is sent to a third party and there are no cookies.
      </p>
      {canChoose && (
        <div>
          <button type="button" className="btn-quiet" onClick={choose} disabled={save.isPending}>
            Use {CAPTCHA_PROVIDER_LABELS.altcha}
          </button>
        </div>
      )}
    </div>
  );
}

function ProviderForm({ provider }: { provider: CaptchaKeyedProvider }) {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const details = data?.captcha.providers[provider];
  const [siteKey, setSiteKey] = useState(details?.siteKey ?? "");
  const [secret, setSecret] = useState("");

  useEffect(() => {
    setSiteKey(details?.siteKey ?? "");
    setSecret("");
  }, [details?.siteKey, details?.secretHash]);

  if (!data || !details) return null;
  const captcha = data.captcha;
  const active = captcha.provider === provider;
  const ready = captcha.available[provider];
  const saved = Boolean(details.secretHash);
  const canChoose = ready && !active && !captcha.providerFromEnv;
  const status = active ? "In use" : ready ? "Keys set" : "Not set up";
  const origin =
    details.source === "workspace"
      ? "Saved here"
      : details.source === "env"
        ? "From the server environment"
        : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const choose = captcha.providerFromEnv ? {} : { captchaProvider: provider };
    save.mutate(
      { ...patchKeys(provider, siteKey.trim(), secret.trim() || undefined), ...choose },
      {
        onSuccess: () => toast({ message: `${CAPTCHA_PROVIDER_LABELS[provider]} keys saved.` }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  function remove() {
    const name = CAPTCHA_PROVIDER_LABELS[provider];
    const warning = active
      ? ` ${name} is in use, so captchas turn off unless the server environment has keys for it.`
      : "";
    if (!confirm(`Remove the saved ${name} keys?${warning}`)) return;
    save.mutate(
      { captchaClear: provider },
      {
        onSuccess: () => toast({ message: `${CAPTCHA_PROVIDER_LABELS[provider]} keys removed.` }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  function choose() {
    save.mutate(
      { captchaProvider: provider },
      {
        onSuccess: () =>
          toast({ message: `Captchas now use ${CAPTCHA_PROVIDER_LABELS[provider]}.` }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <p className="min-w-0 text-[11px] text-faint">{origin}</p>
        <span
          className={`shrink-0 text-[11px] ${active ? "text-fg" : ready ? "text-muted" : "text-faint"}`}
        >
          {status}
        </span>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Site key</span>
        <input
          className="input"
          type="text"
          value={siteKey}
          onChange={(e) => setSiteKey(e.target.value)}
          placeholder={details.source === "env" ? "Using the environment key" : "Site key"}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Secret key</span>
        <input
          className="input"
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={saved ? "Leave blank to keep the current key" : "Secret key"}
          required={!saved && details.source !== "env"}
        />
      </label>
      <div className="flex items-center gap-2">
        {canChoose && (
          <button type="button" className="btn-quiet" onClick={choose} disabled={save.isPending}>
            Use {CAPTCHA_PROVIDER_LABELS[provider]}
          </button>
        )}
        <div className="flex-1" />
        {details.source === "workspace" && (
          <button type="button" className="btn-quiet" onClick={remove} disabled={save.isPending}>
            Remove
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={save.isPending || !siteKey.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

function ProviderPicker({ initial }: { initial: CaptchaProvider }) {
  const [provider, setProvider] = useState(initial);
  return (
    <div className="flex flex-col gap-3">
      <div className="w-64">
        <Select
          label="Captcha provider"
          value={provider}
          options={CAPTCHA_PROVIDERS.map((value) => ({
            value,
            label: CAPTCHA_PROVIDER_LABELS[value],
          }))}
          onChange={setProvider}
        />
      </div>
      {provider === "altcha" ? <AltchaCard /> : <ProviderForm key={provider} provider={provider} />}
    </div>
  );
}

export function CaptchaSettings() {
  const { data, isLoading, error } = useSettings();
  const save = useSaveSettings();

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;
  const captcha = data.captcha;

  return (
    <div className="flex flex-col gap-9">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Provider</h2>
          <p className="mt-1 text-[12px] text-muted">
            Choose reCAPTCHA v2, hCaptcha, or the built-in ALTCHA. For reCAPTCHA and hCaptcha, add
            the site and secret keys here or set them in the server environment. Saving keys here
            also switches to that provider. Keys saved here take priority. The secret key is
            encrypted and hashed, and we never show it again.
          </p>
        </div>
        <ProviderPicker initial={captcha.provider ?? captcha.choice ?? "altcha"} />
        {!captcha.configured && (
          <p className="text-[12px] text-amber-500">
            Captchas are off until a provider has both keys set.
          </p>
        )}
        {captcha.providerFromEnv && (
          <p className="text-[12px] text-muted">
            The provider is pinned by <code>CAPTCHA_PROVIDER</code> on the server.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-[13px] font-medium">Protected actions</h2>
          <p className="mt-1 text-[12px] text-muted">
            Someone has to solve a challenge before these actions go through. People who are signed
            in skip it for suggestions and comments. API keys are not challenged.
          </p>
        </div>
        {CAPTCHA_ACTIONS.map((action) => (
          <div key={action} className="flex flex-col gap-1">
            <Checkbox
              checked={captcha.actions[action]}
              disabled={save.isPending || !captcha.configured || captcha.fromEnv[action]}
              onChange={(value) => save.mutate(patchFor(action, value))}
            >
              {CAPTCHA_ACTION_LABELS[action]}
            </Checkbox>
            <p className="pl-7 text-[11px] text-faint">
              {captcha.fromEnv[action]
                ? "Turned on by CAPTCHA_ACTIONS on the server and cannot be changed here."
                : HINTS[action]}
            </p>
          </div>
        ))}
        <ErrorText error={save.error} />
      </section>
    </div>
  );
}
