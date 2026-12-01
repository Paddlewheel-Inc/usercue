import HCaptcha from "@hcaptcha/react-hcaptcha";
import type { CaptchaAction } from "@usercue/shared";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import ReCAPTCHA from "react-google-recaptcha";
import { useMe } from "../lib/queries";

export interface CaptchaHandle {
  reset: () => void;
}

interface AltchaElement extends HTMLElement {
  reset: () => void;
}

interface AltchaDetail {
  payload?: string;
  state?: string;
}

const ALTCHA_CHALLENGE_URL = "/api/captcha/altcha";

interface CaptchaProps {
  onVerify: (token: string | null) => void;
  action?: CaptchaAction;
  className?: string;
}

export function useCaptcha(action: CaptchaAction) {
  const { data: me } = useMe();
  const provider = me?.captcha?.provider ?? "recaptcha";
  const siteKey =
    provider === "altcha"
      ? ""
      : me?.captcha?.siteKey?.trim() || import.meta.env.VITE_RECAPTCHA_SITE_KEY || "";
  return {
    siteKey,
    provider,
    enabled: Boolean(me?.captcha?.actions?.[action] && (provider === "altcha" || siteKey)),
  };
}

const AltchaWidget = forwardRef<CaptchaHandle, CaptchaProps>(function AltchaWidget(
  { onVerify, className },
  ref,
) {
  const widget = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const onVerifyRef = useRef(onVerify);
  onVerifyRef.current = onVerify;

  useImperativeHandle(
    ref,
    () => ({ reset: () => (widget.current as AltchaElement | null)?.reset() }),
    [],
  );

  useEffect(() => {
    let live = true;
    import("altcha").then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const node = widget.current;
    if (!ready || !node) return;
    const verified = (event: Event) => {
      const detail = (event as CustomEvent<AltchaDetail>).detail;
      onVerifyRef.current(detail?.payload ?? null);
    };
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<AltchaDetail>).detail;
      onVerifyRef.current(detail?.state === "verified" ? (detail.payload ?? null) : null);
    };
    const lost = () => onVerifyRef.current(null);
    node.addEventListener("verified", verified);
    node.addEventListener("statechange", changed);
    node.addEventListener("expired", lost);
    return () => {
      node.removeEventListener("verified", verified);
      node.removeEventListener("statechange", changed);
      node.removeEventListener("expired", lost);
    };
  }, [ready]);

  return (
    <div
      className={`min-h-[60px] w-[304px] max-w-full ${className ?? ""}`}
      style={{ colorScheme: document.documentElement.dataset.theme === "light" ? "light" : "dark" }}
    >
      {ready && (
        <altcha-widget
          ref={widget}
          challenge={ALTCHA_CHALLENGE_URL}
          style={{ "--altcha-max-width": "304px", "--altcha-border-radius": "12px" }}
        />
      )}
    </div>
  );
});

export const Captcha = forwardRef<CaptchaHandle, CaptchaProps>(function Captcha(
  { onVerify, action = "posts", className },
  ref,
) {
  const { siteKey, provider } = useCaptcha(action);
  const altcha = useRef<CaptchaHandle>(null);
  const recaptcha = useRef<ReCAPTCHA>(null);
  const hcaptcha = useRef<HCaptcha>(null);
  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        recaptcha.current?.reset();
        hcaptcha.current?.resetCaptcha();
        altcha.current?.reset();
      },
    }),
    [],
  );
  if (provider === "altcha") {
    return <AltchaWidget ref={altcha} onVerify={onVerify} className={className} />;
  }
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
