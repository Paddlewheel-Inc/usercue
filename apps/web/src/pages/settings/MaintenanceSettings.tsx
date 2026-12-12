import { MAINTENANCE_DEFAULT_REASON, MAINTENANCE_LIMITS } from "@usercue/shared";
import { useEffect, useRef, useState } from "react";
import { AutoTextarea } from "../../components/AutoTextarea";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText, useToast } from "../../components/ui";
import { dateTimeLabel, timeAgo } from "../../lib/format";
import { useMaintenance, useSaveMaintenance } from "../../lib/maintenanceQueries";

export function MaintenanceSettings() {
  const { data, isLoading, error } = useMaintenance();
  const save = useSaveMaintenance();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    if (data && !loaded.current) {
      loaded.current = true;
      setReason(data.reason);
    }
  }, [data]);

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  const trimmed = reason.trim();
  const changed = trimmed !== data.reason;

  function apply(enabled: boolean) {
    save.mutate(
      { enabled, reason: trimmed },
      {
        onSuccess: (state) => {
          setConfirming(false);
          setReason(state.reason);
          toast({
            message: enabled
              ? data?.enabled
                ? "Saved the maintenance message."
                : "Maintenance mode is on."
              : "Maintenance mode is off.",
          });
        },
      },
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="Maintenance mode">
        Close the site while you make changes. Everyone without the Maintenance mode permission sees
        a maintenance page with your message instead of the boards, roadmap, changelog, posts,
        profiles and embeds, and the API refuses their requests. They can still open the sign-in
        page. People with the permission use the site as normal.
      </SectionHead>

      <div
        className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 text-[13px] ${
          data.enabled ? "bg-accent-soft text-accent-text" : "bg-hover/60 text-muted"
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${data.enabled ? "bg-accent" : "bg-faint"}`}
        />
        {data.enabled ? (
          <p>
            <span className="font-medium">On</span>
            {data.since !== null && (
              <span title={dateTimeLabel(data.since)}> since {timeAgo(data.since)}</span>
            )}
            {data.by && <span>, turned on by {data.by.name}</span>}.
          </p>
        ) : (
          <p>Off. Everyone can use the site.</p>
        )}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[12px] text-muted">Message for visitors</span>
        <AutoTextarea
          className="input h-auto min-h-20 rounded-2xl py-2.5 leading-5"
          value={reason}
          maxLength={MAINTENANCE_LIMITS.reason}
          placeholder={MAINTENANCE_DEFAULT_REASON}
          onChange={(e) => setReason(e.target.value)}
        />
        <span className="flex px-1 text-[11px] text-faint">
          <span className="flex-1">Plain text. Leave it empty to use the default message.</span>
          <span>
            {reason.length}/{MAINTENANCE_LIMITS.reason}
          </span>
        </span>
      </label>

      {!confirming && <ErrorText error={save.error} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {data.enabled ? (
          <>
            <button
              type="button"
              className="btn-quiet h-8 px-3"
              disabled={!changed || save.isPending}
              onClick={() => apply(true)}
            >
              Save message
            </button>
            <button
              type="button"
              className="btn-primary h-8 px-4"
              disabled={save.isPending}
              onClick={() => apply(false)}
            >
              Turn off maintenance mode
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-primary h-8 px-4"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              setConfirming(true);
            }}
          >
            Turn on maintenance mode
          </button>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          message={trimmed || MAINTENANCE_DEFAULT_REASON}
          pending={save.isPending}
          error={save.error}
          onCancel={() => setConfirming(false)}
          onConfirm={() => apply(true)}
        />
      )}
    </section>
  );
}

function ConfirmDialog({
  message,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  message: string;
  pending: boolean;
  error: Error | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="maintenance-confirm-title"
      className="card m-auto w-[min(26rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onCancel}
    >
      <div className="flex flex-col gap-3">
        <p id="maintenance-confirm-title" className="text-[13px] font-medium">
          Turn on maintenance mode?
        </p>
        <p className="text-[12px] text-muted">
          Everyone without the Maintenance mode permission loses access straight away. That includes
          signed-in members, staff without the permission, embeds and API keys. They see this
          message until you turn maintenance mode off:
        </p>
        <p className="whitespace-pre-line break-words rounded-xl bg-hover/60 px-3 py-2 text-[12px]">
          {message}
        </p>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary h-8 px-4"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "Turning on…" : "Turn on"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
