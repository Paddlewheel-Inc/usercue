import type HCaptcha from "@hcaptcha/react-hcaptcha";
import { type CaptchaAction, captchaAsksSignedIn } from "@usercue/shared";
import {
  type ComponentPropsWithRef,
  type ComponentType,
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type ReCAPTCHA from "react-google-recaptcha";
import { useMe } from "../lib/queries";
import { useTheme } from "../lib/theme";

function CaptchaFailed() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 px-3 text-center">
      <p role="alert" className="text-[12px] text-muted">
        Couldn't load the captcha. Check your connection, then try again.
      </p>
      <button type="button" className="btn-ghost" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}

function lazyWidget<P>(load: () => Promise<{ default: ComponentType<P> }>) {
  return lazy<ComponentType<P>>(() => load().catch(() => ({ default: CaptchaFailed })));
}

const HCaptchaWidget = lazyWidget<ComponentPropsWithRef<typeof HCaptcha>>(
  () => import("@hcaptcha/react-hcaptcha"),
);
const ReCAPTCHAWidget = lazyWidget<ComponentPropsWithRef<typeof ReCAPTCHA>>(
  () => import("react-google-recaptcha"),
);

export interface CaptchaHandle {
  reset: () => void;
}

interface AltchaElement extends HTMLElement {
  reset: () => void;
  verify: () => Promise<unknown>;
}

interface AltchaDetail {
  payload?: string;
  state?: string;
}

const ALTCHA_CHALLENGE_URL = "/api/captcha/altcha";

function solve(node: AltchaElement | null) {
  node?.verify().catch(() => undefined);
}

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
    enabled: Boolean(
      me?.captcha?.actions?.[action] &&
        (provider === "altcha" || siteKey) &&
        (!me.user || captchaAsksSignedIn(action)),
    ),
  };
}

const AltchaWidget = forwardRef<CaptchaHandle, CaptchaProps>(function AltchaWidget(
  { onVerify, className },
  ref,
) {
  const widget = useRef<AltchaElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [theme] = useTheme();
  const onVerifyRef = useRef(onVerify);
  onVerifyRef.current = onVerify;

  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        widget.current?.reset();
        solve(widget.current);
      },
    }),
    [],
  );

  useEffect(() => {
    let live = true;
    import("altcha").then(
      () => live && setReady(true),
      () => live && setFailed(true),
    );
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
    const lost = () => {
      onVerifyRef.current(null);
      solve(node);
    };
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
      style={{ colorScheme: theme }}
    >
      {failed && <CaptchaFailed />}
      {ready && (
        <altcha-widget
          ref={widget}
          auto="onload"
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
  const [theme] = useTheme();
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
      <Suspense fallback={null}>
        {provider === "hcaptcha" ? (
          <HCaptchaWidget
            ref={hcaptcha}
            sitekey={siteKey}
            theme={theme}
            onVerify={onVerify}
            onExpire={() => onVerify(null)}
            onError={() => onVerify(null)}
          />
        ) : (
          <ReCAPTCHAWidget
            ref={recaptcha}
            sitekey={siteKey}
            onChange={onVerify}
            onExpired={() => onVerify(null)}
            onErrored={() => onVerify(null)}
          />
        )}
      </Suspense>
    </div>
  );
});
