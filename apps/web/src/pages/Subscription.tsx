import { Link, useParams } from "wouter";
import { Logo } from "../components/PublicLayout";
import { ErrorText } from "../components/ui";
import { useLeaveSubscription, useSubscription } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function SubscriptionPage() {
  const token = useParams<{ token: string }>().token ?? "";
  const { data, isLoading, error } = useSubscription(token);
  const leave = useLeaveSubscription(token);
  usePageTitle([error && !data ? "Link not valid" : "Unsubscribe"]);

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-sm animate-in flex-col items-center gap-5 text-center">
        <Logo />
        {isLoading && <p className="text-muted">Checking your link…</p>}
        {error && !data && <ErrorText error={error} />}
        {data && (
          <>
            <h1 className="text-base font-semibold tracking-tight">
              {leave.isSuccess ? "You're unsubscribed" : "Unsubscribe from updates?"}
            </h1>
            <ErrorText error={leave.error} />
            {!leave.isSuccess && (
              <button
                type="button"
                className="btn-primary h-9 px-5"
                disabled={leave.isPending}
                onClick={() => leave.mutate()}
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
