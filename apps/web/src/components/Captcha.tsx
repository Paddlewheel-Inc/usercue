import HCaptcha from "@hcaptcha/react-hcaptcha";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { Turnstile } from "@marsidev/react-turnstile";
import type { CaptchaAction } from "@usercue/shared";
import { forwardRef, useImperativeHandle, useRef } from "react";
import ReCAPTCHA from "react-google-recaptcha";
import { useMe } from "../lib/queries";

export interface CaptchaHandle {
  reset: () => void;
}

interface CaptchaProps {
  onVerify: (token: string | null) => void;
  action?: CaptchaAction;
  className?: string;
}

export function useCaptcha(action: CaptchaAction) {
  const { data: me } = useMe();
  const siteKey = me?.captcha?.siteKey?.trim() || "";
  return {
    siteKey,
    enabled: Boolean(me?.captcha?.actions?.[action] && siteKey),
    captchaType: me?.captcha?.captchaType || "none",
  };
}

export const Captcha = forwardRef<CaptchaHandle, CaptchaProps>(function Captcha(
  { onVerify, action = "posts", className },
  ref,
) {
  const { siteKey, enabled, captchaType } = useCaptcha(action);
  const widget = useRef<ReCAPTCHA>(null);
  useImperativeHandle(ref, () => ({ reset: () => widget.current?.reset() }), []);
  if (!siteKey) return null;
  if (!enabled) return null;

  if (captchaType === "hcaptcha") {
    return (
      <div className={className}>
        <HCaptcha
          sitekey={siteKey}
          onVerify={onVerify}
          onExpire={() => onVerify(null)}
          onError={() => onVerify(null)}
        />
      </div>
    );
  }
  if (captchaType === "turnstile") {
    return (
      <div className={className}>
        <Turnstile
          siteKey={siteKey}
          onSuccess={onVerify}
          onExpire={() => onVerify(null)}
          onError={() => onVerify(null)}
        />
      </div>
    );
  }
  if (captchaType === "recaptcha") {
    return (
      <div className={className}>
        <ReCAPTCHA
          ref={widget}
          sitekey={siteKey}
          onChange={onVerify}
          onExpired={() => onVerify(null)}
          onErrored={() => onVerify(null)}
        />
      </div>
    );
  }

  return null;
});
