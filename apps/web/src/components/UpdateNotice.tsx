import { Link } from "wouter";
import { can, useMe } from "../lib/queries";
import { useUpdateStatus } from "../lib/updateQueries";
import { resultText } from "../lib/updates";
import { ArrowUp } from "./icons";

const RECENT_MS = 14 * 24 * 60 * 60 * 1000;

export function UpdateNotice() {
  const { data: me } = useMe();
  const { data } = useUpdateStatus({ enabled: can(me, "manage_settings") });
  const status = data?.status;
  if (!data?.canManage || data.mode !== "managed" || !status) return null;

  const last = status.last;
  const failed =
    last &&
    !["ok", "restored"].includes(last.result) &&
    Date.now() - Date.parse(last.at) < RECENT_MS;
  if (!failed && !status.latest) return null;

  return (
    <Link
      href="/admin/settings/updates"
      className="card flex items-center gap-3 px-4 py-3 text-[13px] transition-colors hover:bg-hover/60"
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text">
        <ArrowUp />
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          {failed
            ? "The last update didn't finish"
            : `UserCue ${status.latest?.version} is available`}
        </span>
        <span className="block text-[12px] text-muted">
          {failed && last ? resultText(last) : `You're running ${data.running}.`}
        </span>
      </span>
      <span className="text-[12px] font-medium text-accent-text">
        {failed ? "Details" : "Update"}
      </span>
    </Link>
  );
}
