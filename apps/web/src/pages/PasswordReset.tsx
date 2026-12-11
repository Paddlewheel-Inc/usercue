import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { Captcha, type CaptchaHandle, useCaptcha } from "../components/Captcha";
import { ChevronLeft } from "../components/icons";
import { Logo } from "../components/PublicLayout";
import { ErrorText } from "../components/ui";
import { useCompleteReset, useForgotPassword, useResetInfo } from "../lib/securityQueries";
import { usePageTitle } from "../lib/title";

function Shell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  usePageTitle([title]);
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-[22rem] animate-in flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-5 text-center">
          <Logo wordmark={false} large />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1.5 text-[13px] leading-5 text-balance text-muted">{subtitle}</p>
          </div>
        </div>
        <div className="flex w-full flex-col gap-3">{children}</div>
        <Link
          href="/login"
          className="inline-flex items-center gap-1 text-[12px] text-muted transition-colors hover:text-fg"
        >
          <ChevronLeft width={12} height={12} />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const request = useForgotPassword();
  const [email, setEmail] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);
  const { enabled: captchaEnabled } = useCaptcha("login");

  function submit(e: FormEvent) {
    e.preventDefault();
    request.mutate(
      { email, captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined },
      {
        onError: () => {
          captchaRef.current?.reset();
          setCaptchaToken(null);
        },
      },
    );
  }

  const result = request.data;

  return (
    <Shell
      title="Reset your password"
      subtitle="Enter the email you sign in with and we will send you a link."
    >
      {result ? (
        <div className="flex flex-col gap-2 rounded-xl bg-hover/60 px-4 py-3 text-[13px] leading-5">
          {result.emailAvailable ? (
            <p>If an account uses {email}, a reset link is on its way. It works for one hour.</p>
          ) : (
            <p>This workspace can&apos;t send email. Ask a workspace owner for a reset link.</p>
          )}
          {result.emailAvailable && result.staffAskOwner && (
            <p className="text-muted">Staff accounts need to ask an owner for a reset link.</p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            className="input h-9"
            type="email"
            placeholder="Email address"
            aria-label="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
          {captchaEnabled && (
            <Captcha
              ref={captchaRef}
              action="login"
              className="self-center"
              onVerify={setCaptchaToken}
            />
          )}
          <ErrorText error={request.error} />
          <button
            type="submit"
            className="btn-primary h-9"
            disabled={request.isPending || (captchaEnabled && !captchaToken)}
          >
            {request.isPending ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPasswordPage() {
  const params = useParams<{ token: string }>();
  const token = params.token ?? "";
  const { data, isLoading, error } = useResetInfo(token);
  const complete = useCompleteReset(token);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && password !== confirm;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return;
    complete.mutate(password);
  }

  return (
    <Shell
      title="Choose a new password"
      subtitle={
        data ? `For ${data.email}.` : "Use the link from your email or your workspace owner."
      }
    >
      {isLoading && <p className="text-center text-muted">Checking your link…</p>}
      <ErrorText error={error} />
      {complete.isSuccess ? (
        <div className="flex flex-col gap-3">
          <p className="rounded-xl bg-hover/60 px-4 py-3 text-[13px] leading-5">
            Your password is changed and every device was signed out.
          </p>
          <Link href="/login" className="btn-primary h-9">
            Sign in
          </Link>
        </div>
      ) : (
        data && (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <input
              className="input h-9"
              type="password"
              placeholder="New password (min. 8 characters)"
              aria-label="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
            <input
              className="input h-9"
              type="password"
              placeholder="Repeat the new password"
              aria-label="Repeat the new password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
            {mismatch && (
              <p className="px-1 text-[12px] text-rose-500">The passwords don&apos;t match.</p>
            )}
            <ErrorText error={complete.error} />
            <button
              type="submit"
              className="btn-primary h-9"
              disabled={complete.isPending || mismatch}
            >
              {complete.isPending ? "Saving…" : "Save password"}
            </button>
          </form>
        )
      )}
    </Shell>
  );
}
