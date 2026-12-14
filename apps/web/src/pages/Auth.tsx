import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Captcha, type CaptchaHandle, useCaptcha } from "../components/Captcha";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Key,
  Lock,
  Mail,
  UserIcon,
} from "../components/icons";
import { OAuthButtons } from "../components/OAuthButtons";
import { Logo } from "../components/PublicLayout";
import { ThemeToggle } from "../components/ThemeToggle";
import { ErrorText } from "../components/ui";
import { ApiError } from "../lib/api";
import { useAuth, useAuthMethods, useMe } from "../lib/queries";
import { usePasskeySignIn, usePasskeyTwoFactor, useTwoFactorLogin } from "../lib/securityQueries";
import { usePageTitle } from "../lib/title";
import { passkeysSupported, shownError } from "../lib/webauthn";

function Field({
  icon,
  trailing,
  children,
}: {
  icon: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="group relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint transition-colors group-focus-within:text-accent-text">
        {icon}
      </span>
      {children}
      {trailing && <div className="absolute top-1/2 right-2 -translate-y-1/2">{trailing}</div>}
    </div>
  );
}

const FIELD = "input h-9! pl-10! focus:bg-hover! focus:shadow-none! focus:ring-0!";

export function AuthPage({ mode }: { mode: "login" | "setup" | "signin" }) {
  const { login, setup } = useAuth();
  const { data: me } = useMe();
  const { data: methods, isFetched } = useAuthMethods();
  const [, navigate] = useLocation();
  const search = new URLSearchParams(useSearch());
  const oauthError = search.get("error");
  const [twoFactor, setTwoFactor] = useState(search.get("twoFactor") === "1" && mode === "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupKey, setSetupKey] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  const isSetup = mode === "setup";
  const askSetupKey = isSetup && Boolean(me?.setupKeyRequired);
  const isSignin = mode === "signin";
  const captchaAction = isSetup ? "setup" : "login";
  const { enabled: captchaEnabled } = useCaptcha(captchaAction);
  const mutation = isSetup ? setup : login;
  const showOAuth = !isSetup && Boolean(methods?.providers.length);
  const forceOAuth = isFetched && methods?.passwordLogin === false;
  const showPassword = isSetup || (!isSignin && isFetched && !forceOAuth);
  const passkey = usePasskeySignIn();
  const showPasskey =
    !isSetup && isFetched && !forceOAuth && Boolean(methods?.passkeys) && passkeysSupported();
  const siteName = me?.siteName?.trim() || "your workspace";
  usePageTitle([twoFactor ? "Two-factor check" : isSetup ? "Create your workspace" : "Sign in"]);

  function resetCaptcha() {
    captchaRef.current?.reset();
    setCaptchaToken(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const token = captchaEnabled ? (captchaToken ?? undefined) : undefined;
    if (isSetup) {
      setup.mutate(
        {
          name,
          email,
          password,
          captchaToken: token,
          setupKey: askSetupKey ? setupKey : undefined,
        },
        { onError: resetCaptcha },
      );
    } else {
      login.mutate(
        { email, password, captchaToken: token },
        {
          onSuccess: (result) => {
            if (result.twoFactor) {
              setPassword("");
              setTwoFactor(true);
              return;
            }
            navigate("/admin");
          },
          onError: resetCaptcha,
        },
      );
    }
  }

  const title = isSetup
    ? "Create your workspace"
    : isSignin || forceOAuth
      ? "Sign in"
      : "Welcome back";
  const subtitle = isSetup
    ? "This account will own the workspace and can invite everyone else."
    : isSignin
      ? "Use a connected account to post, vote and comment."
      : forceOAuth
        ? "Use a connected account to continue."
        : `Sign in to manage ${siteName}.`;

  if (twoFactor) {
    return <TwoFactorStep onDone={() => navigate("/admin")} onCancel={() => setTwoFactor(false)} />;
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-48 left-1/2 size-[40rem] -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
        <div className="absolute -right-40 -bottom-40 size-[28rem] rounded-full bg-accent/10 blur-3xl" />
      </div>

      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <div className="relative flex w-full max-w-[22rem] animate-in flex-col items-center gap-6">
        <form onSubmit={submit} className="flex w-full flex-col gap-3">
          <div className="mb-5 flex flex-col items-center gap-5 text-center">
            <Logo wordmark={false} large />
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
              <p className="mt-1.5 text-[13px] leading-5 text-balance text-muted">{subtitle}</p>
            </div>
          </div>

          {oauthError && (
            <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-center text-xs text-rose-500">
              {oauthError}
            </p>
          )}

          {captchaEnabled && (
            <Captcha
              ref={captchaRef}
              action={captchaAction}
              className="self-center"
              onVerify={setCaptchaToken}
            />
          )}

          {(showOAuth || showPasskey) && (
            <>
              {showOAuth && (
                <OAuthButtons
                  next={isSignin ? "board" : "admin"}
                  className="btn-quiet h-9 w-full gap-2.5"
                  captchaToken={captchaEnabled ? captchaToken : undefined}
                />
              )}
              {showPasskey && (
                <>
                  <button
                    type="button"
                    className="btn-quiet h-9 w-full gap-2.5"
                    disabled={passkey.isPending}
                    onClick={() =>
                      passkey.mutate(undefined, {
                        onSuccess: () => navigate(isSignin ? "/" : "/admin"),
                      })
                    }
                  >
                    <Key width={15} height={15} />
                    {passkey.isPending ? "Waiting for your passkey…" : "Sign in with a passkey"}
                  </button>
                  <ErrorText error={shownError(passkey.error)} />
                </>
              )}
              {showPassword && (
                <p className="my-1 text-center text-[11px] tracking-[0.14em] text-faint uppercase">
                  or
                </p>
              )}
            </>
          )}

          {!showOAuth && forceOAuth && !isSignin && (
            <p className="text-center text-[12px] text-muted">No sign-in methods are turned on.</p>
          )}

          {isSignin && forceOAuth && !showOAuth && (
            <p className="text-center text-[12px] text-muted">Sign-in isn&apos;t configured yet.</p>
          )}

          {showPassword && (
            <>
              {askSetupKey && (
                <div className="space-y-1.5">
                  <Field icon={<Key width={15} height={15} />}>
                    <input
                      className={`${FIELD} font-mono`}
                      placeholder="Setup key"
                      aria-label="Setup key"
                      value={setupKey}
                      onChange={(e) => setSetupKey(e.target.value)}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      maxLength={200}
                      required
                    />
                  </Field>
                  <p className="px-1 text-[12px] text-muted">
                    Find it on your instance page in the usercue.app dashboard.
                  </p>
                </div>
              )}
              {isSetup && (
                <Field icon={<UserIcon width={15} height={15} />}>
                  <input
                    className={FIELD}
                    placeholder="Your name"
                    aria-label="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    required
                  />
                </Field>
              )}
              <Field icon={<Mail width={15} height={15} />}>
                <input
                  className={FIELD}
                  type="email"
                  placeholder="Email address"
                  aria-label="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </Field>
              <Field
                icon={<Lock width={15} height={15} />}
                trailing={
                  <button
                    type="button"
                    className="flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-fg/[0.06] hover:text-fg"
                    aria-label={showSecret ? "Hide password" : "Show password"}
                    aria-pressed={showSecret}
                    onClick={() => setShowSecret((value) => !value)}
                  >
                    {showSecret ? (
                      <EyeOff width={15} height={15} />
                    ) : (
                      <Eye width={15} height={15} />
                    )}
                  </button>
                }
              >
                <input
                  className={`${FIELD} pr-10!`}
                  type={showSecret ? "text" : "password"}
                  placeholder="Password (min. 8 characters)"
                  aria-label="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isSetup ? "new-password" : "current-password"}
                  minLength={8}
                  required
                />
              </Field>
              {!isSetup && (
                <Link
                  href="/forgot-password"
                  className="self-end px-1 text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline"
                >
                  Forgot password?
                </Link>
              )}
              <ErrorText error={mutation.error} />
              <button
                type="submit"
                className="btn-primary mt-2 h-9 w-full gap-1 text-sm"
                disabled={mutation.isPending || (captchaEnabled && !captchaToken)}
              >
                {mutation.isPending
                  ? isSetup
                    ? "Creating workspace…"
                    : "Signing in…"
                  : isSetup
                    ? "Create workspace"
                    : "Continue"}
                {!mutation.isPending && <ChevronRight width={14} height={14} />}
              </button>
            </>
          )}
        </form>

        {isSignin && (
          <p className="text-center text-[12px] text-muted">
            {forceOAuth ? null : showOAuth ? (
              <>
                Staff?{" "}
                <Link
                  href="/login"
                  className="font-medium text-fg underline-offset-2 hover:underline"
                >
                  Workspace login
                </Link>
              </>
            ) : (
              <>
                Sign-in isn&apos;t configured yet.{" "}
                <Link
                  href="/login"
                  className="font-medium text-fg underline-offset-2 hover:underline"
                >
                  Staff can log in here
                </Link>
                .
              </>
            )}
          </p>
        )}

        {!isSetup && (
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-[12px] text-muted transition-colors hover:text-fg"
          >
            <ChevronLeft width={12} height={12} />
            Back to the board
          </Link>
        )}
      </div>
    </div>
  );
}

function TwoFactorStep({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const verify = useTwoFactorLogin();
  const passkey = usePasskeyTwoFactor();
  const { data: methods } = useAuthMethods();
  const [code, setCode] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    verify.mutate(code.trim(), {
      onSuccess: onDone,
      onError: (error) => {
        if (error instanceof ApiError && error.status === 410) onCancel();
      },
    });
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <form onSubmit={submit} className="flex w-full max-w-[22rem] animate-in flex-col gap-3">
        <div className="mb-5 flex flex-col items-center gap-5 text-center">
          <Logo wordmark={false} large />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Two-factor check</h1>
            <p className="mt-1.5 text-[13px] leading-5 text-balance text-muted">
              Enter the 6-digit code from your authenticator app or one of your recovery codes, or
              use a passkey.
            </p>
          </div>
        </div>
        <Field icon={<Key width={15} height={15} />}>
          <input
            className={`${FIELD} font-mono tracking-widest`}
            placeholder="123456"
            aria-label="Two-factor or recovery code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            inputMode="text"
            autoFocus
            maxLength={20}
            required
          />
        </Field>
        <ErrorText error={verify.error} />
        <button
          type="submit"
          className="btn-primary mt-2 h-9 w-full gap-1 text-sm"
          disabled={verify.isPending || code.trim().length < 6}
        >
          {verify.isPending ? "Checking…" : "Verify"}
          {!verify.isPending && <ChevronRight width={14} height={14} />}
        </button>
        {methods?.passkeys && passkeysSupported() && (
          <>
            <button
              type="button"
              className="btn-quiet h-9 w-full gap-2.5"
              disabled={passkey.isPending}
              onClick={() =>
                passkey.mutate(undefined, {
                  onSuccess: onDone,
                  onError: (error) => {
                    if (error instanceof ApiError && error.status === 410) onCancel();
                  },
                })
              }
            >
              <Key width={15} height={15} />
              {passkey.isPending ? "Waiting for your passkey…" : "Use a passkey instead"}
            </button>
            <ErrorText error={shownError(passkey.error)} />
          </>
        )}
        <button
          type="button"
          className="inline-flex items-center justify-center gap-1 text-[12px] text-muted transition-colors hover:text-fg"
          onClick={onCancel}
        >
          <ChevronLeft width={12} height={12} />
          Use a different account
        </button>
      </form>
    </div>
  );
}
