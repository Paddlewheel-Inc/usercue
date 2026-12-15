import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText } from "../../components/ui";
import { useTestImap } from "../../lib/emailInQueries";
import { timeAgo } from "../../lib/format";
import { useTestTracker } from "../../lib/githubQueries";
import { HEALTH_KEY, type HealthCheck, useHealth } from "../../lib/healthQueries";
import { useTestProjectManagement } from "../../lib/projectManagement";
import { useTestEmail, useTestWebhook } from "../../lib/queries";

const STATUS = {
  ok: { label: "OK", dot: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400" },
  off: { label: "Not set up", dot: "bg-faint", text: "text-muted" },
  problem: { label: "Problem", dot: "bg-rose-500", text: "text-rose-500" },
} as const;

export function HealthSettings() {
  const { data, error, isFetching, refetch } = useHealth();
  const checks = data?.checks ?? [];
  const groups = [...new Set(checks.map((check) => check.group))];
  const problems = checks.filter((check) => check.status === "problem").length;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <SectionHead title="Health">
            Check that each connection is set up and that saved secrets can still be read.
            {data &&
              (problems
                ? ` ${problems} ${problems === 1 ? "thing needs" : "things need"} attention.`
                : " Everything set up is working.")}
          </SectionHead>
        </div>
        <button
          type="button"
          className="btn-quiet h-7 shrink-0 px-2.5"
          disabled={isFetching}
          onClick={() => refetch()}
        >
          {isFetching ? "Checking…" : "Check again"}
        </button>
      </div>
      <ErrorText error={error} />
      {groups.map((group) => (
        <div key={group} className="flex flex-col gap-2">
          <h3 className="px-1 text-[11px] text-muted">{group}</h3>
          <ul className="flex flex-col gap-2">
            {checks
              .filter((check) => check.group === group)
              .map((check) => (
                <HealthRow key={check.id} check={check} />
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function HealthRow({ check }: { check: HealthCheck }) {
  const qc = useQueryClient();
  const email = useTestEmail();
  const imap = useTestImap();
  const webhook = useTestWebhook();
  const pm = useTestProjectManagement();
  const tracker = useTestTracker();
  const status = STATUS[check.status];
  const refresh = () => qc.invalidateQueries({ queryKey: HEALTH_KEY });

  const pending =
    email.isPending || imap.isPending || webhook.isPending || pm.isPending || tracker.isPending;
  const canTest = check.test !== null && check.status !== "off";
  const fixHref = check.status === "problem" ? check.href : null;
  function runTest() {
    if (check.test === "email") email.mutate(undefined, { onSettled: refresh });
    else if (check.test === "imap") imap.mutate({}, { onSettled: refresh });
    else if (check.test === "webhook" && check.webhookId !== null) {
      webhook.mutate(check.webhookId, { onSettled: refresh });
    } else if (check.test === "project-management") pm.mutate(undefined, { onSettled: refresh });
    else if (check.test === "linear" || check.test === "jira") {
      tracker.mutate(check.test, { onSettled: refresh });
    }
  }

  const result = email.data
    ? { ok: true, message: `Test email sent to ${email.data.to}.` }
    : imap.data
      ? { ok: true, message: imap.data.message }
      : webhook.data
        ? {
            ok: webhook.data.ok,
            message: webhook.data.ok
              ? `Test delivered (HTTP ${webhook.data.status}).`
              : webhook.data.message,
          }
        : pm.data
          ? { ok: true, message: pm.data.message }
          : tracker.data
            ? { ok: true, message: tracker.data.message }
            : null;

  return (
    <li className="flex flex-col gap-1.5 rounded-2xl bg-hover/60 px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${status.dot}`} />
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{check.label}</p>
        <span className={`shrink-0 text-[12px] ${status.text}`}>{status.label}</span>
      </div>
      <p className="pl-4 text-[12px] leading-5 text-muted">
        {check.detail}
        {check.at !== null && <span className="text-faint"> {timeAgo(check.at)}.</span>}
      </p>
      {(canTest || fixHref) && (
        <div className="flex flex-wrap items-center gap-2 pl-4 pt-1">
          {canTest && (
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={pending}
              onClick={runTest}
            >
              {pending ? "Testing…" : check.test === "email" ? "Send test email" : "Test"}
            </button>
          )}
          {fixHref && (
            <Link href={fixHref} className="btn-quiet h-7 px-2.5">
              Fix in settings
            </Link>
          )}
        </div>
      )}
      {result && (
        <p className={`pl-4 text-[12px] ${result.ok ? "text-muted" : "text-rose-500"}`}>
          {result.message}
        </p>
      )}
      <div className="pl-4">
        <ErrorText
          error={email.error ?? imap.error ?? webhook.error ?? pm.error ?? tracker.error}
        />
      </div>
    </li>
  );
}
