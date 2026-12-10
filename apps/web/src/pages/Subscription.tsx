import { Link, useParams } from "wouter";
import { Logo } from "../components/PublicLayout";
import { ErrorText } from "../components/ui";
import { useSubscription, useUpdateSubscription } from "../lib/queries";

export function SubscriptionPage() {
  const token = useParams<{ token: string }>().token ?? "";
  const { data, isLoading, error } = useSubscription(token);
  const change = useUpdateSubscription(token);
  const left = change.isSuccess && change.variables === "unsubscribe";
  const confirmed = Boolean(data?.confirmed);

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-sm animate-in flex-col items-center gap-5 text-center">
        <Logo />
        {isLoading && <p className="text-muted">Checking your link…</p>}
        {error && !data && <ErrorText error={error} />}
        {data && (
          <>
            <h1 className="text-base font-semibold tracking-tight">
              {left
                ? "You're unsubscribed"
                : confirmed
                  ? "You're subscribed to updates"
                  : "Confirm your subscription"}
            </h1>
            <ErrorText error={change.error} />
            {!left && !confirmed && (
              <button
                type="button"
                className="btn-primary h-9 px-5"
                disabled={change.isPending}
                onClick={() => change.mutate("confirm")}
              >
                Confirm
              </button>
            )}
            {!left && (
              <button
                type="button"
                className="btn-quiet h-9"
                disabled={change.isPending}
                onClick={() => change.mutate("unsubscribe")}
              >
                Unsubscribe
              </button>
            )}
          </>
        )}
        <Link href="/changelog" className="text-[12px] text-faint hover:text-muted">
          Go to the changelog
        </Link>
      </div>
    </div>
  );
}
