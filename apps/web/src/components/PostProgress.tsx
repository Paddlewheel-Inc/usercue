import { useState } from "react";
import { dateTimeLabel, timeAgo } from "../lib/format";
import { usePostProgress } from "../lib/previewQueries";
import { SectionTitle } from "./details";

type Item = NonNullable<ReturnType<typeof usePostProgress>["data"]>["items"][number];

const DOT: Record<Item["kind"], string> = {
  created: "bg-faint",
  status: "bg-sky-500",
  linked: "bg-zinc-400",
  merged: "bg-violet-500",
  released: "bg-sky-500",
  completed: "bg-violet-500",
  preview: "bg-amber-500",
  invited: "bg-amber-500",
  shipped: "bg-accent",
  validation: "bg-emerald-500",
};

export function PostProgress({ postId }: { postId: number }) {
  const { data } = usePostProgress(postId);
  const [open, setOpen] = useState(false);
  const items = data?.items ?? [];
  if (items.length < 2) return null;
  const shown = open ? items : items.slice(-1);
  return (
    <section className="flex flex-col gap-3" aria-label="Progress">
      <SectionTitle
        title="Progress"
        count={items.length}
        open={open}
        onToggle={() => setOpen(!open)}
      />
      <ol className="relative flex flex-col gap-3 pl-5">
        {open && (
          <span aria-hidden className="absolute top-1.5 bottom-1.5 left-[5px] w-px bg-line" />
        )}
        {shown.map((item) => (
          <li key={item.id} className="relative flex min-w-0 flex-col">
            <span
              aria-hidden
              className={`absolute top-[5px] -left-5 size-[11px] rounded-full border-2 border-bg ${DOT[item.kind]}`}
            />
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
              <span className="font-medium">{item.title}</span>
              {item.staffOnly && <span className="chip h-5 px-2 text-[10px]">Staff only</span>}
              <time className="text-[11px] text-faint" title={dateTimeLabel(item.at)}>
                {timeAgo(item.at)}
              </time>
            </p>
            {item.detail &&
              (item.url ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="truncate text-[12px] text-muted hover:text-fg hover:underline"
                >
                  {item.detail}
                </a>
              ) : (
                <span className="truncate text-[12px] text-muted">{item.detail}</span>
              ))}
          </li>
        ))}
      </ol>
    </section>
  );
}
