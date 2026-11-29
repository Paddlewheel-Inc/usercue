import {
  CAPTCHA_ACTION_LABELS,
  CAPTCHA_ACTIONS,
  CAPTCHA_PROVIDER_LABELS,
  CAPTCHA_PROVIDERS,
  type CaptchaAction,
  type CaptchaProvider,
} from "@usercue/shared";
import { Checkbox, ErrorText } from "../../components/ui";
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

const KEYS: Record<CaptchaProvider, [string, string]> = {
  recaptcha: ["RECAPTCHA_SITE_KEY", "RECAPTCHA_SECRET_KEY"],
  hcaptcha: ["HCAPTCHA_SITE_KEY", "HCAPTCHA_SECRET_KEY"],
};

function ProviderRow({
  provider,
  ready,
  active,
}: {
  provider: CaptchaProvider;
  ready: boolean;
  active: boolean;
}) {
  const [site, secret] = KEYS[provider];
  return (
    <li className="flex items-baseline justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[13px]">{CAPTCHA_PROVIDER_LABELS[provider]}</p>
        <p className="text-[11px] text-faint">
          <code>{site}</code> and <code>{secret}</code>
        </p>
      </div>
      <span
        className={`shrink-0 text-[11px] ${active ? "text-fg" : ready ? "text-muted" : "text-faint"}`}
      >
        {active ? "In use" : ready ? "Keys set" : "Not set up"}
      </span>
    </li>
  );
}

export function CaptchaSettings() {
  const { data, isLoading } = useSettings();
  const save = useSaveSettings();

  if (isLoading || !data) return null;
  const captcha = data.captcha;

  return (
    <div className="flex flex-col gap-9">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Provider</h2>
          <p className="mt-1 text-[12px] text-muted">
            Use reCAPTCHA v2 or hCaptcha. Add a provider's site and secret keys to your server
            environment and restart. The site key is public; the secret key stays on the server and
            verifies every challenge.
          </p>
        </div>
        <ul className="flex flex-col gap-1.5">
          {CAPTCHA_PROVIDERS.map((provider) => (
            <ProviderRow
              key={provider}
              provider={provider}
              ready={captcha.available[provider]}
              active={captcha.provider === provider}
            />
          ))}
        </ul>
        {!captcha.configured && (
          <p className="text-[12px] text-amber-500">
            Captchas are off until a provider has both keys set on the server.
          </p>
        )}
        {captcha.configured && captcha.available.recaptcha && captcha.available.hcaptcha && (
          <p className="text-[12px] text-muted">
            Both providers are set up. Set <code>CAPTCHA_PROVIDER</code> to <code>recaptcha</code>{" "}
            or <code>hcaptcha</code> to choose which one is used.
          </p>
        )}
        <ErrorText error={save.error} />
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-[13px] font-medium">Protected actions</h2>
          <p className="mt-1 text-[12px] text-muted">
            Someone has to solve a challenge before these actions go through. API keys are not
            challenged.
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
      </section>
    </div>
  );
}
