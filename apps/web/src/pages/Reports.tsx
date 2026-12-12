import { REPORT_REASON_LABELS } from "@usercue/shared";
import { useState } from "react";
import { Link } from "wouter";
import { Empty, ErrorText } from "../components/ui";
import { useReports, useResolveReport } from "../lib/communityQueries";
import { timeAgo } from "../lib/format";
import { can, useMe } from "../lib/queries";
import { usePageTitle } from "../lib/title";
import { AdminShell } from "./Admin";

export function Reports() {
  usePageTitle(["Reports"]);
  return (
    <AdminShell work="reports">
      <section className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-7 sm:px-8 sm:py-10">
          <ReportList />
        </div>
      </section>
    </AdminShell>
  );
}

function ReportList() {
  const { data: me } = useMe();
  const allowed = can(me, "manage_posts");
  const { data: reports, isLoading, error, isFetching, refetch } = useReports(allowed);

  if (!allowed) {
    return <p className="text-muted">You need the Edit posts permission to review reports.</p>;
  }

  return (
    <>
      <header>
        <h1 className="text-base font-semibold tracking-tight">Reports</h1>
        <p className="mt-1.5 text-muted">
          Posts and comments people flagged. The most reported items come first.
        </p>
      </header>
      {!reports && error && (
        <div className="flex flex-col items-start gap-2">
          <ErrorText error={error} />
          <button
            type="button"
            className="btn-ghost"
            disabled={isFetching}
            onClick={() => refetch()}
          >
            {isFetching ? "Loading…" : "Try again"}
          </button>
        </div>
      )}
      {!isLoading && reports?.length === 0 && (
        <Empty title="No open reports">Anything people flag shows up here.</Empty>
      )}
      <ul className="flex flex-col gap-3">
        {reports?.map((report) => (
          <ReportCard key={`${report.postId}:${report.commentId ?? 0}`} report={report} />
        ))}
      </ul>
    </>
  );
}

type Report = NonNullable<ReturnType<typeof useReports>["data"]>[number];

function ReportCard({ report }: { report: Report }) {
  const { data: me } = useMe();
  const resolve = useResolveReport();
  const [showAll, setShowAll] = useState(false);
  const target = { postId: report.postId, commentId: report.commentId };
  const href = `/admin/requests/${report.postId}${report.commentId ? `#comment-${report.commentId}` : ""}`;
  const canDelete = can(me, "delete_posts");
  const canSuspend = Boolean(report.authorId) && can(me, "manage_users") && !report.authorSuspended;
  const busy = resolve.isPending;
  const entries = showAll ? report.entries : report.entries.slice(0, 3);

  return (
    <li className="card flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium text-faint uppercase tracking-[0.08em]">
            {report.kind === "comment" ? "Comment on" : "Suggestion"}
          </p>
          <Link
            href={href}
            className="mt-0.5 block truncate text-[14px] font-medium hover:underline"
          >
            {report.title}
          </Link>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
            <span>by {report.authorName || "Unknown"}</span>
            {report.authorSuspended && <span className="chip h-5 text-[11px]">Suspended</span>}
            <span className="text-faint">·</span>
            <span>last reported {timeAgo(report.lastAt)}</span>
          </p>
        </div>
        <span
          className="inline-flex h-7 shrink-0 items-center rounded-full bg-rose-500/10 px-2.5 text-[12px] font-medium text-rose-600 tabular-nums"
          title="Reports"
        >
          {report.count} {report.count === 1 ? "report" : "reports"}
        </span>
      </div>

      {report.excerpt && (
        <blockquote className="rounded-xl bg-hover/60 px-3 py-2 text-[13px] leading-5 whitespace-pre-line text-fg/90">
          {report.excerpt}
        </blockquote>
      )}

      <div className="flex flex-wrap gap-1.5">
        {report.reasons.map((item) => (
          <span key={item.reason} className="chip h-6 text-[11px]">
            {REPORT_REASON_LABELS[item.reason]}
            {item.count > 1 && <span className="ml-1 text-faint">{item.count}</span>}
          </span>
        ))}
      </div>

      <ul className="flex flex-col gap-1.5 text-[12px]">
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap gap-x-2 text-muted">
            <span className="font-medium text-fg">{entry.reporterName}</span>
            <span>{REPORT_REASON_LABELS[entry.reason]}</span>
            <span className="text-faint">{timeAgo(entry.createdAt)}</span>
            {entry.details && <span className="basis-full text-fg/80">“{entry.details}”</span>}
          </li>
        ))}
        {report.entries.length > 3 && (
          <li>
            <button
              type="button"
              className="text-[12px] text-muted hover:text-fg"
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Show fewer" : `Show all ${report.entries.length}`}
            </button>
          </li>
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <button
          type="button"
          className="btn-ghost h-8 px-3"
          disabled={busy}
          onClick={() => resolve.mutate({ ...target, action: "dismiss" })}
        >
          Dismiss
        </button>
        {canDelete && (
          <button
            type="button"
            className="btn-ghost h-8 px-3 text-rose-600"
            disabled={busy}
            onClick={() => {
              const what = report.kind === "comment" ? "comment and its replies" : "suggestion";
              if (confirm(`Delete this ${what}? This can't be undone.`)) {
                resolve.mutate({ ...target, action: "delete" });
              }
            }}
          >
            Delete {report.kind === "comment" ? "comment" : "suggestion"}
          </button>
        )}
        {canSuspend && report.authorId && (
          <button
            type="button"
            className="btn-ghost h-8 px-3"
            disabled={busy}
            onClick={() => {
              if (!report.authorId) return;
              if (!confirm(`Suspend ${report.authorName}? They will be signed out.`)) return;
              resolve.mutate({ ...target, action: "suspend" });
            }}
          >
            Suspend author
          </button>
        )}
        <ErrorText error={resolve.error} />
      </div>
    </li>
  );
}
