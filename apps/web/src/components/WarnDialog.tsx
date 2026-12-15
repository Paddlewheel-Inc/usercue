import { WARNING_LIMITS } from "@usercue/shared";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { confirmChange, warningRemoval } from "../lib/confirmChange";
import { dateTimeLabel, timeAgo } from "../lib/format";
import { useRemoveWarning, useUserWarnings, useWarnUser } from "../lib/warningQueries";
import { Alert, Trash } from "./icons";
import { ErrorText, useToast } from "./ui";

function Modal({
  labelledBy,
  onClose,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!dialog.current?.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.current?.showModal();
    }
    return () => opener.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={labelledBy}
      className="card m-auto w-[min(28rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      {children}
    </dialog>
  );
}

export function WarnDialog({
  userId,
  name,
  post,
  onClose,
}: {
  userId: number;
  name: string;
  post?: { id: number; title: string };
  onClose: () => void;
}) {
  const warn = useWarnUser();
  const toast = useToast();
  const [reason, setReason] = useState("");

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (warn.isPending || !reason.trim()) return;
    warn.mutate(
      { userId, reason: reason.trim(), postId: post?.id ?? null },
      {
        onSuccess: () => {
          toast({ message: `Warning sent to ${name}.` });
          onClose();
        },
      },
    );
  }

  return (
    <Modal labelledBy="warn-title" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="flex gap-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Alert width={15} height={15} />
          </span>
          <div className="min-w-0">
            <p id="warn-title" className="text-[13px] font-medium">
              Warn {name}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              {name} gets this as a private warning in their Messages, and by email if email is set
              up. It doesn't suspend them. Only staff who can warn people see past warnings.
            </p>
          </div>
        </div>
        {post && (
          <p className="truncate rounded-xl bg-hover/60 px-3 py-2 text-[12px] text-muted">
            About “{post.title}”
          </p>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Reason</span>
          <textarea
            className="input h-auto min-h-28 resize-none rounded-2xl py-2.5 leading-5"
            value={reason}
            maxLength={WARNING_LIMITS.reason}
            rows={4}
            required
            placeholder="For example: please keep comments about the idea, not the people posting it."
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </label>
        <ErrorText error={warn.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary h-8 px-4"
            disabled={warn.isPending || !reason.trim()}
          >
            Send warning
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function WarningHistory({
  userId,
  name,
  onWarn,
  onClose,
}: {
  userId: number;
  name: string;
  onWarn?: () => void;
  onClose: () => void;
}) {
  const { data, isLoading, error } = useUserWarnings(userId);
  const remove = useRemoveWarning();
  const warnings = data?.warnings ?? [];

  return (
    <Modal labelledBy="warnings-title" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div>
          <p id="warnings-title" className="text-[13px] font-medium">
            Warnings for {name}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            Warnings stay until someone removes them. Only staff who can warn people see this list.
          </p>
        </div>
        {!data && error && <ErrorText error={error} />}
        {data && warnings.length === 0 && (
          <p className="rounded-xl bg-hover/60 px-3 py-3 text-[13px] text-muted">
            {name} has no warnings.
          </p>
        )}
        {!isLoading && warnings.length > 0 && (
          <ul className="flex max-h-[min(24rem,60vh)] flex-col gap-2 overflow-y-auto">
            {warnings.map((warning) => (
              <li
                key={warning.id}
                className="flex gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-[11px] text-faint">
                    {warning.authorName} ·{" "}
                    <time
                      dateTime={new Date(warning.createdAt * 1000).toISOString()}
                      title={dateTimeLabel(warning.createdAt)}
                    >
                      {timeAgo(warning.createdAt)}
                    </time>
                  </p>
                  <p className="whitespace-pre-line break-words text-[13px] leading-5">
                    {warning.reason}
                  </p>
                  {warning.post &&
                    (warning.post.exists && warning.post.id !== null ? (
                      <Link
                        href={`/post/${warning.post.id}`}
                        className="w-fit text-[12px] text-accent-text hover:underline"
                      >
                        About “{warning.post.title}”
                      </Link>
                    ) : (
                      <p className="text-[12px] text-faint">
                        About “{warning.post.title}”, since deleted
                      </p>
                    ))}
                </div>
                <button
                  type="button"
                  aria-label="Remove warning"
                  title="Remove warning"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
                  disabled={remove.isPending}
                  onClick={async () => {
                    if (await confirmChange(warningRemoval(name))) {
                      remove.mutate({ userId, warningId: warning.id });
                    }
                  }}
                >
                  <Trash width={13} height={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <ErrorText error={remove.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
            Close
          </button>
          {onWarn && (
            <button type="button" className="btn-primary h-8 px-4" onClick={onWarn}>
              Warn {name}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
