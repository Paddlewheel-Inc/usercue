import { useEffect, useRef, useState } from "react";
import { onConfirmRequest, type PendingConfirm } from "../lib/confirmChange";

export function ConfirmDialog() {
  const [request, setRequest] = useState<PendingConfirm | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => onConfirmRequest(setRequest), []);

  useEffect(() => {
    if (request) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.current?.open) dialog.current?.showModal();
      cancel.current?.focus();
      return;
    }
    opener.current?.focus();
    opener.current = null;
  }, [request]);

  if (!request) return null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirm-change-title"
      aria-describedby="confirm-change-body"
      className="card m-auto w-[min(26rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={() => request.resolve(false)}
    >
      <div className="flex flex-col gap-3">
        <div>
          <p id="confirm-change-title" className="text-[13px] font-medium">
            {request.title}
          </p>
          <p id="confirm-change-body" className="mt-1 text-[12px] leading-5 text-muted">
            {request.body}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            ref={cancel}
            type="button"
            className="btn-quiet h-8 px-3"
            onClick={() => request.resolve(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className={
              request.danger
                ? "btn-quiet h-8 bg-rose-500/10 px-4 text-rose-500 hover:bg-rose-500/15"
                : "btn-primary h-8 px-4"
            }
            onClick={() => request.resolve(true)}
          >
            {request.action}
          </button>
        </div>
      </div>
    </dialog>
  );
}
