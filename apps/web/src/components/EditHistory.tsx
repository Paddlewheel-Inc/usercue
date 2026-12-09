import { useEffect, useRef, useState } from "react";
import { dateTimeLabel, timeAgo } from "../lib/format";
import { can, type HistoryTarget, useDeleteRevision, useHistory, useMe } from "../lib/queries";
import { RichText } from "./RichText";
import { Avatar, ErrorText } from "./ui";

export interface Version {
  id: number | null;
  current: boolean;
  title: string;
  body: string;
  authorName: string;
  authorAvatar: string | null;
  createdAt: number;
}

export function EditedLabel({ target, editedAt }: { target: HistoryTarget; editedAt: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="rounded text-faint transition-colors hover:text-fg hover:underline"
        title={`Edited ${dateTimeLabel(editedAt)}. Show edit history.`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Edited
      </button>
      {open && <HistoryDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryDialog({ target, onClose }: { target: HistoryTarget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data: me } = useMe();
  const history = useHistory(target);
  const remove = useDeleteRevision(target);
  const canDelete = can(me, "manage_posts") && !me?.user?.suspended;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="history-title"
      className="card m-auto max-h-[min(40rem,calc(100%-2rem))] w-[min(36rem,calc(100%-1.5rem))] animate-rise overflow-y-auto p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <div className="mb-3 flex items-center gap-2">
        <h2 id="history-title" className="flex-1 text-[15px] font-semibold">
          Edit history
        </h2>
        <button type="button" className="btn-quiet h-7 px-2.5" onClick={onClose}>
          Close
        </button>
      </div>
      {history.isLoading && <p className="text-[13px] text-muted">Loading…</p>}
      {history.data ? (
        <HistoryList
          versions={history.data}
          showTitle={target.commentId === undefined}
          deleting={remove.isPending}
          onDelete={
            canDelete
              ? (id) => {
                  if (confirm("Delete this version? This can’t be undone.")) remove.mutate(id);
                }
              : undefined
          }
        />
      ) : (
        <ErrorText error={history.error} />
      )}
      <ErrorText error={remove.error} />
    </dialog>
  );
}

export function HistoryList({
  versions,
  showTitle,
  deleting = false,
  onDelete,
}: {
  versions: Version[];
  showTitle: boolean;
  deleting?: boolean;
  onDelete?: (revisionId: number) => void;
}) {
  return (
    <ol className="flex flex-col gap-3">
      {versions.map((version) => (
        <li key={version.id ?? "current"} className="rounded-xl border p-3">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
            <Avatar name={version.authorName} src={version.authorAvatar} size="xs" />
            <span className="font-medium text-fg">{version.authorName}</span>
            <time title={dateTimeLabel(version.createdAt)}>{timeAgo(version.createdAt)}</time>
            <span className="flex-1" />
            {version.current ? (
              <span className="chip text-accent-text">Current</span>
            ) : (
              onDelete &&
              version.id !== null && (
                <button
                  type="button"
                  disabled={deleting}
                  className="rounded-full px-2 py-0.5 font-medium text-faint transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                  onClick={() => version.id !== null && onDelete(version.id)}
                >
                  Delete
                </button>
              )
            )}
          </p>
          {showTitle && <p className="mt-2 text-[14px] font-semibold">{version.title}</p>}
          <div className="mt-1 text-[14px] leading-6">
            {version.body ? (
              <RichText html={version.body} />
            ) : (
              <p className="text-faint">No description</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
