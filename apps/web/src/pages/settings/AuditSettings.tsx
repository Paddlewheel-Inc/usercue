import { Fragment, type ReactNode, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Avatar, Empty, ErrorText } from "../../components/ui";
import { Segmented } from "../../components/work";
import { dateTimeLabel } from "../../lib/format";
import { useAudit } from "../../lib/queries";

type Kind = "content" | "people" | "settings" | "developer";

const FILTERS: readonly { value: Kind | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "content", label: "Content" },
  { value: "people", label: "People" },
  { value: "settings", label: "Settings" },
  { value: "developer", label: "Developer" },
];

const KIND_LABELS: Record<string, string> = {
  content: "Content",
  people: "People",
  settings: "Settings",
  developer: "Developer",
  other: "Other",
};

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

const humanize = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function dayKey(unixSeconds: number) {
  const date = new Date(unixSeconds * 1000);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(unixSeconds: number) {
  const now = Math.floor(Date.now() / 1000);
  if (dayKey(unixSeconds) === dayKey(now)) return "Today";
  if (dayKey(unixSeconds) === dayKey(now - 86_400)) return "Yesterday";
  return dayFormat.format(unixSeconds * 1000);
}

function Summary({ action, text }: { action: string; text: string }) {
  const keys = text.match(/^Changed (settings|branding): (.+)$/);
  if (keys && (action === "settings.updated" || action === "branding.updated")) {
    return (
      <span>
        changed {keys[1]}
        {(keys[2] ?? "").split(", ").map((key) => (
          <span key={key} className="chip ml-1.5 h-5 px-2 align-middle text-[11px] text-fg">
            {humanize(key)}
          </span>
        ))}
      </span>
    );
  }

  const sentence = text.charAt(0).toLowerCase() + text.slice(1);
  const parts: ReactNode[] = [];
  for (const [index, part] of sentence.split(/(“[^”]*”)/).entries()) {
    if (!part) continue;
    parts.push(
      part.startsWith("“") ? (
        <span key={index} className="font-medium text-fg">
          {part}
        </span>
      ) : (
        part
      ),
    );
  }
  return <span>{parts}</span>;
}

export function AuditSettings() {
  const [kind, setKind] = useState<Kind | "all">("all");
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useAudit(
    kind === "all" ? undefined : kind,
  );
  const entries = data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <section className="flex flex-col gap-5">
      <SectionHead title="Audit log">
        Who changed what in your workspace. Entries are kept for over a year.
      </SectionHead>

      <div className="max-w-md">
        <Segmented label="Filter by type" value={kind} options={FILTERS} onChange={setKind} />
      </div>

      <ErrorText error={error} />
      {!isLoading && entries.length === 0 && (
        <Empty title={kind === "all" ? "Nothing logged yet" : "Nothing here yet"}>
          {kind === "all"
            ? "Changes to settings, people and requests will show up here."
            : "No changes of this type have been logged."}
        </Empty>
      )}

      <ol className="flex flex-col">
        {entries.map((entry, index) => {
          const newDay =
            index === 0 || dayKey(entries[index - 1]?.createdAt ?? 0) !== dayKey(entry.createdAt);
          return (
            <Fragment key={entry.id}>
              {newDay && (
                <li
                  aria-hidden
                  className={`px-1 pb-2 text-[12px] font-medium text-faint ${index === 0 ? "" : "pt-6"}`}
                >
                  {dayLabel(entry.createdAt)}
                </li>
              )}
              <li className="-mx-3 flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-hover/50">
                <Avatar name={entry.actorName} src={entry.actorAvatar} size="md" />
                <p className="min-w-0 flex-1 text-[13px] leading-6 text-muted">
                  <span className="mr-1.5 font-medium text-fg">{entry.actorName}</span>
                  <Summary action={entry.action} text={entry.summary} />
                </p>
                <span className="hidden shrink-0 text-[11px] text-faint sm:inline">
                  {KIND_LABELS[entry.kind]}
                </span>
                <time
                  className="w-16 shrink-0 text-right text-[12px] text-faint tabular-nums"
                  dateTime={new Date(entry.createdAt * 1000).toISOString()}
                  title={dateTimeLabel(entry.createdAt)}
                >
                  {timeFormat.format(entry.createdAt * 1000)}
                </time>
              </li>
            </Fragment>
          );
        })}
      </ol>

      {hasNextPage && (
        <button
          type="button"
          className="btn-ghost w-fit"
          disabled={isFetchingNextPage}
          onClick={() => fetchNextPage()}
        >
          {isFetchingNextPage ? "Loading…" : "Load more"}
        </button>
      )}
    </section>
  );
}
