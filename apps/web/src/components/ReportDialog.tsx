import {
  REPORT_LIMITS,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type ReportReason,
} from "@usercue/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { useReportContent } from "../lib/communityQueries";
import { useMe } from "../lib/queries";
import { Captcha, type CaptchaHandle, useCaptcha } from "./Captcha";
import { ErrorText } from "./ui";

export function useCanReport(authorId?: number | null) {
  const { data: me } = useMe();
  const user = me?.user;
  if (user?.suspended) return false;
  if (user && authorId != null && user.id === authorId) return false;
  if (!user && !me?.identity && me?.allowGuestFeedback === false) return false;
  return true;
}

export function ReportDialog({
  postId,
  commentId = null,
  onClose,
}: {
  postId: number;
  commentId?: number | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);
  const report = useReportContent();
  const { enabled: captchaEnabled } = useCaptcha("comments");
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [done, setDone] = useState<{ title: string; body: string } | null>(null);
  const what = commentId ? "comment" : "suggestion";

  useEffect(() => {
    if (!dialog.current?.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.current?.showModal();
    }
    return () => opener.current?.focus();
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason) return;
    report.mutate(
      {
        postId,
        commentId,
        reason,
        details: details.trim() || undefined,
        captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined,
      },
      {
        onSuccess: () =>
          setDone({ title: "Report sent", body: "Thanks. The team will take a look." }),
        onError: (error) => {
          captchaRef.current?.reset();
          setCaptchaToken(null);
          if (error instanceof ApiError && error.status === 409) {
            setDone({ title: "Already reported", body: error.message });
          }
        },
      },
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="report-title"
      className="card m-auto w-[min(26rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      {done ? (
        <div className="flex flex-col gap-3">
          <p id="report-title" className="text-[13px] font-medium">
            {done.title}
          </p>
          <p className="text-[12px] text-muted">{done.body}</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary h-8 px-4" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div>
            <p id="report-title" className="text-[13px] font-medium">
              Report this {what}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              Only the team sees reports. Pick the reason that fits best.
            </p>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">Reason</legend>
            {REPORT_REASONS.map((item) => (
              <label
                key={item}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-colors ${
                  reason === item ? "bg-accent-soft text-accent-text" : "hover:bg-hover"
                }`}
              >
                <input
                  type="radio"
                  name="reason"
                  value={item}
                  className="accent-[var(--accent)]"
                  checked={reason === item}
                  onChange={() => setReason(item)}
                />
                {REPORT_REASON_LABELS[item]}
              </label>
            ))}
          </fieldset>
          <textarea
            className="input h-auto min-h-16 resize-none rounded-2xl py-2.5 leading-5"
            placeholder="Anything else the team should know (optional)"
            value={details}
            maxLength={REPORT_LIMITS.details}
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
          />
          {captchaEnabled && (
            <Captcha ref={captchaRef} action="comments" onVerify={setCaptchaToken} />
          )}
          <ErrorText error={report.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary h-8 px-4"
              disabled={!reason || report.isPending || (captchaEnabled && !captchaToken)}
            >
              Send report
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
