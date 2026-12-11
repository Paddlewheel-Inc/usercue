import { useParams } from "wouter";
import { Logo } from "../components/PublicLayout";
import { ErrorText } from "../components/ui";
import { useSetUnsubscribed, useUnsubscribe } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function UnsubscribePage() {
  const token = useParams<{ token: string }>().token ?? "";
  const { data, isLoading, error } = useUnsubscribe(token);
  const change = useSetUnsubscribed(token);
  const done = Boolean(data) && !data?.subscribed;
  usePageTitle([error && !data ? "Link not valid" : "Unsubscribe"]);

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-sm animate-in flex-col items-center gap-5 text-center">
        <Logo />

        {isLoading && <p className="text-muted">Checking your link…</p>}
        {error && !data && (
          <div>
            <h1 className="text-base font-semibold tracking-tight">Link not valid</h1>
            <p className="mt-1 text-muted">
              This unsubscribe link is broken or incomplete. You can change which emails you get
              from your account settings.
            </p>
            <a href="/account" className="btn-ghost mt-4 inline-flex h-9">
              Account settings
            </a>
          </div>
        )}

        {data && (
          <>
            <div>
              <h1 className="text-base font-semibold tracking-tight">
                {done ? "You're unsubscribed" : `Unsubscribe from ${data.label}?`}
              </h1>
              <p className="mt-1 text-muted">
                {done
                  ? `${data.email} won't get ${data.label} anymore.`
                  : `${data.email} will stop getting ${data.label}. You can turn them back on any time in your account settings.`}
              </p>
            </div>
            <ErrorText error={change.error} />
            {done ? (
              <button
                type="button"
                className="btn-quiet h-9"
                disabled={change.isPending}
                onClick={() => change.mutate(true)}
              >
                Changed your mind? Resubscribe
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary h-9 px-5"
                disabled={change.isPending}
                onClick={() => change.mutate(false)}
              >
                {change.isPending ? "Unsubscribing…" : "Unsubscribe"}
              </button>
            )}
            <a href="/account" className="text-[12px] text-faint hover:text-muted">
              Manage all email preferences
            </a>
          </>
        )}
      </div>
    </div>
  );
}
