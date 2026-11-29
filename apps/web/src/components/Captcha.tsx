import HCaptcha from "@hcaptcha/react-hcaptcha";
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
  const siteKey = me?.captcha?.siteKey?.trim() || import.meta.env.VITE_RECAPTCHA_SITE_KEY || "";
  return {
    siteKey,
    provider: me?.captcha?.provider ?? "recaptcha",
    enabled: Boolean(me?.captcha?.actions?.[action] && siteKey),
  };
}

export const Captcha = forwardRef<CaptchaHandle, CaptchaProps>(function Captcha(
  { onVerify, action = "posts", className },
  ref,
) {
  const { siteKey, provider } = useCaptcha(action);
  const recaptcha = useRef<ReCAPTCHA>(null);
  const hcaptcha = useRef<HCaptcha>(null);
  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        recaptcha.current?.reset();
        hcaptcha.current?.resetCaptcha();
      },
    }),
    [],
  );
  if (!siteKey) return null;

  return (
    <div
      className={`h-[78px] w-[304px] max-w-full overflow-hidden rounded-lg bg-hover/60 ${className ?? ""}`}
    >
      {provider === "hcaptcha" ? (
        <HCaptcha
          ref={hcaptcha}
          sitekey={siteKey}
          theme={document.documentElement.dataset.theme === "light" ? "light" : "dark"}
          onVerify={onVerify}
          onExpire={() => onVerify(null)}
          onError={() => onVerify(null)}
        />
      ) : (
        <ReCAPTCHA
          ref={recaptcha}
          sitekey={siteKey}
          onChange={onVerify}
          onExpired={() => onVerify(null)}
          onErrored={() => onVerify(null)}
        />
      )}
    </div>
  );
});
