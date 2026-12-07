import { Link } from "wouter";
import { useReportCount } from "../lib/communityQueries";
import { can, useMe } from "../lib/queries";
import { Flag } from "./icons";

export function ReportsNotice() {
  const { data: me } = useMe();
  const { data } = useReportCount(can(me, "manage_posts"));
  const open = data?.open ?? 0;
  if (!open) return null;
  return (
    <Link
      href="/admin/reports"
      className="card flex items-center gap-3 px-4 py-3 text-[13px] transition-colors hover:bg-hover/60"
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-600">
        <Flag />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          {open} {open === 1 ? "item needs" : "items need"} a look
        </span>
        <span className="block text-[12px] text-muted">People reported posts or comments.</span>
      </span>
      <span className="text-[12px] font-medium text-accent-text">Review</span>
    </Link>
  );
}
