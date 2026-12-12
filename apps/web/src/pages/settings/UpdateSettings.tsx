import type { UpdateRelease, UpdateStatus, UpdatesResponse } from "@usercue/shared";
import { type ReactNode, useEffect, useState } from "react";
import { Check } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import { timeAgo } from "../../lib/format";
import { timeZoneOptions } from "../../lib/timeZones";
import {
  useCheckForUpdates,
  useRequestUpdate,
  useSaveSchedule,
  useUpdateStatus,
} from "../../lib/updateQueries";
import {
  browserTimeZone,
  checkNotice,
  formatWindow,
  hourOptions,
  type ProgressPhase,
  type ProgressStep,
  progressNote,
  progressPercent,
  progressPhase,
  progressSteps,
  requestState,
  resultText,
  scheduleFormChanged,
  scheduleFormStart,
  unsupportedText,
} from "../../lib/updates";

const HOURS = hourOptions().map((value) => ({ value, label: value }));

function releaseDate(release: UpdateRelease) {
  if (!release.publishedAt) return null;
  return new Date(release.publishedAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl bg-hover/60 px-4 py-3 text-[12px] leading-relaxed text-muted">
      {children}
    </p>
  );
}

export function UpdateSettings() {
  const [tracking, setTracking] = useState<{
    target: string;
    requestId: string;
    startedAt: number;
    before: UpdateStatus["last"];
  } | null>(null);
  const [savedScheduleId, setSavedScheduleId] = useState<string | null>(null);
  const [checkId, setCheckId] = useState<string | null>(null);
  const query = useUpdateStatus({
    polling: tracking !== null,
    pollWhile: (latest) =>
      (savedScheduleId !== null && latest?.status?.scheduleRequest?.id !== savedScheduleId) ||
      (checkId !== null && latest?.status?.checkRequest?.id !== checkId),
  });
  const { data, isLoading, error } = query;

  if (isLoading) return <p className="py-4 text-[12px] text-muted">Loading…</p>;
  if (tracking) {
    return (
      <UpdateProgress
        target={tracking.target}
        requestId={tracking.requestId}
        startedAt={tracking.startedAt}
        before={tracking.before}
        reachable={!query.isError}
        data={data ?? null}
        onClose={() => setTracking(null)}
      />
    );
  }
  if (!data) return <ErrorText error={error} />;

  if (data.mode === "hosted") {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="Updates">Your host keeps UserCue up to date.</SectionHead>
        <p className="text-[13px]">Running {data.running}</p>
      </section>
    );
  }

  if (data.mode === "manual" || !data.status) return <ManualUpdates running={data.running} />;

  return (
    <div className="flex flex-col gap-10">
      <VersionSection
        data={data}
        status={data.status}
        checkId={checkId}
        onChecked={setCheckId}
        onStarted={(target, requestId) =>
          setTracking({
            target,
            requestId,
            startedAt: Date.now(),
            before: data.status?.last ?? null,
          })
        }
      />
      <ScheduleSection
        data={data}
        status={data.status}
        savedId={savedScheduleId}
        onSaved={setSavedScheduleId}
      />
    </div>
  );
}

function ManualUpdates({ running }: { running: string }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Updates">
        This server wasn't set up with the UserCue installer, so it can't update itself from here.
      </SectionHead>
      <p className="text-[13px]">Running {running}</p>
      <p className="text-[12px] text-muted">
        To update a Docker Compose install, run these in its folder. Take a backup first.
      </p>
      <pre className="rounded-xl bg-hover/60 px-3 py-2 font-mono text-[12px]">
        docker compose pull{"\n"}docker compose up -d
      </pre>
      <p className="text-[12px] text-muted">
        Servers set up with the installer update themselves, with a backup before each update.
      </p>
    </section>
  );
}

const CHECK_FAILED = new Error(
  "The server couldn't reach GitHub to check for new releases. Check that it can reach github.com, then try again.",
);

function VersionSection({
  data,
  status,
  checkId,
  onChecked,
  onStarted,
}: {
  data: UpdatesResponse;
  status: UpdateStatus;
  checkId: string | null;
  onChecked: (id: string) => void;
  onStarted: (target: string, requestId: string) => void;
}) {
  const request = useRequestUpdate();
  const check = useCheckForUpdates();
  const latest = status.latest;
  const busy = status.state !== "idle" || data.pending.update !== null;
  const staleCheck = checkNotice(status.checkedAt, Date.now());
  const checkState = requestState({
    pending: data.pending.check,
    savedId: checkId,
    report: status.checkRequest,
  });
  const checking = check.isPending || checkState === "waiting";

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <SectionHead title="Version">
            Updates install stable releases only. A backup is taken first, and if the new version
            doesn't start, the server goes back to it.
          </SectionHead>
        </div>
        {data.canManage && status.schedule.supported && (
          <button
            type="button"
            className="btn-quiet h-7 shrink-0 px-2.5"
            disabled={busy || checking}
            onClick={() => check.mutate(undefined, { onSuccess: (result) => onChecked(result.id) })}
          >
            {checking ? "Checking…" : "Check now"}
          </button>
        )}
      </div>
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-[13px]">
        <dt className="text-muted">Running</dt>
        <dd>{data.running}</dd>
        <dt className="text-muted">Newest stable</dt>
        <dd>
          {latest ? (
            <>
              {latest.version}
              {releaseDate(latest) && (
                <span className="text-muted"> · released {releaseDate(latest)}</span>
              )}{" "}
              <a
                href={latest.notesUrl}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-accent-text"
              >
                What's new
              </a>
            </>
          ) : status.checkedAt ? (
            <span>
              You're on the newest release.{" "}
              <span className="text-muted">
                Checked {timeAgo(Math.floor(Date.parse(status.checkedAt) / 1000))}.
              </span>
            </span>
          ) : (
            <span className="text-muted">Not checked yet.</span>
          )}
        </dd>
      </dl>
      <ErrorText error={checkState === "failed" ? CHECK_FAILED : check.error} />
      {staleCheck && checkState !== "failed" && <Notice>{staleCheck}</Notice>}
      {latest && data.canManage && !status.schedule.supported && (
        <Notice>To update this server, run the install command again on it.</Notice>
      )}
      {latest && data.canManage && status.schedule.supported && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            className="btn-primary h-9 self-start px-4"
            disabled={busy || request.isPending}
            onClick={() =>
              request.mutate(latest.version, {
                onSuccess: (result) => onStarted(latest.version, result.id),
              })
            }
          >
            Update now
          </button>
          <p className="text-[12px] text-muted">Takes about 2 minutes. A backup is taken first.</p>
        </div>
      )}
      {busy && <Notice>An update is waiting or running on the server.</Notice>}
      {status.nextMajor && (
        <Notice>
          UserCue {status.nextMajor.version} is a new major version, which can need changes on the
          server.{" "}
          <a
            href={status.nextMajor.notesUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-text"
          >
            Read what's changed
          </a>
          , then move to it by running the install command again on the server.
        </Notice>
      )}
      {status.last && <p className="text-[12px] text-muted">{resultText(status.last)}</p>}
      {!data.canManage && (
        <Notice>Only owners can update UserCue or change when it updates.</Notice>
      )}
      <ErrorText error={request.error} />
    </section>
  );
}

const SCHEDULE_REFUSED = new Error(
  "The server couldn't use this schedule, so the previous one still applies. Details are in logs/update.log in the UserCue folder on the server.",
);

function ScheduleSection({
  data,
  status,
  savedId,
  onSaved,
}: {
  data: UpdatesResponse;
  status: UpdateStatus;
  savedId: string | null;
  onSaved: (id: string) => void;
}) {
  const schedule = status.schedule;
  const save = useSaveSchedule();
  const initial = scheduleFormStart(schedule, browserTimeZone());
  const initialZone = initial.timeZone;
  const [enabled, setEnabled] = useState(schedule.enabled);
  const [start, setStart] = useState(schedule.start);
  const [end, setEnd] = useState(schedule.end);
  const [timeZone, setTimeZone] = useState(initialZone);
  useEffect(() => {
    setEnabled(schedule.enabled);
    setStart(schedule.start);
    setEnd(schedule.end);
    setTimeZone(initialZone);
  }, [schedule.enabled, schedule.start, schedule.end, initialZone]);
  const saveState = requestState({
    pending: data.pending.schedule,
    savedId,
    report: status.scheduleRequest,
  });
  const zones = timeZoneOptions(timeZone);
  const changed = scheduleFormChanged(initial, { enabled, start, end, timeZone });

  if (!schedule.supported) {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="Automatic updates">
          Update to new stable releases at a time you choose.
        </SectionHead>
        <Notice>{schedule.reason ? unsupportedText(schedule.reason) : null}</Notice>
      </section>
    );
  }

  if (!data.canManage) {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="Automatic updates">
          Update to new stable releases at a time you choose.
        </SectionHead>
        <p className="text-[13px]">{schedule.enabled ? `On, ${formatWindow(schedule)}` : "Off"}</p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Automatic updates">
        Update to new stable releases at a random moment in the window you choose. Major versions
        are never installed automatically.
      </SectionHead>
      <Checkbox checked={enabled} disabled={save.isPending} onChange={setEnabled}>
        Update automatically
      </Checkbox>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-28 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">From</span>
          <Select
            label="From"
            value={start}
            options={HOURS}
            disabled={!enabled}
            onChange={setStart}
          />
        </div>
        <div className="flex w-28 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Until</span>
          <Select label="Until" value={end} options={HOURS} disabled={!enabled} onChange={setEnd} />
        </div>
      </div>
      <div className="flex w-full max-w-lg flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Time zone</span>
        <Select
          label="Time zone"
          value={timeZone}
          options={zones}
          disabled={!enabled}
          onChange={setTimeZone}
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn-primary h-8 px-3"
          disabled={!changed || save.isPending}
          onClick={() =>
            save.mutate(
              { enabled, start, end, timeZone },
              { onSuccess: (saved) => onSaved(saved.id) },
            )
          }
        >
          Save
        </button>
        {saveState === "waiting" && (
          <span className="text-[12px] text-muted">The server applies this within a minute.</span>
        )}
      </div>
      <ErrorText error={saveState === "refused" ? SCHEDULE_REFUSED : save.error} />
    </section>
  );
}

const PHASE_TEXT: Record<
  Exclude<ProgressPhase, "failed" | "refused">,
  (target: string) => string
> = {
  waiting: () => "Waiting for the server to start the update…",
  downloading: (target) =>
    `Downloading ${target}. UserCue keeps running until the download finishes.`,
  updating: () => "Backing up and installing. UserCue is offline for a couple of minutes.",
  done: () => "Reloading the page…",
  slow: () =>
    "This is taking longer than expected. The server keeps a log in logs/update.log in the UserCue folder.",
};

function UpdateProgress({
  target,
  requestId,
  startedAt,
  before,
  reachable,
  data,
  onClose,
}: {
  target: string;
  requestId: string;
  startedAt: number;
  before: UpdateStatus["last"];
  reachable: boolean;
  data: UpdatesResponse | null;
  onClose: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const phase = progressPhase({
    reachable,
    running: data?.running ?? null,
    status: data?.status ?? null,
    target,
    startedAt,
    now,
    before,
    requestId,
  });
  const [since, setSince] = useState({ phase, at: startedAt });
  useEffect(() => {
    if (phase !== since.phase) setSince({ phase, at: Date.now() });
  }, [phase, since.phase]);
  useEffect(() => {
    if (phase !== "done") return;
    const timer = setTimeout(() => window.location.reload(), 1200);
    return () => clearTimeout(timer);
  }, [phase]);
  const percent = progressPercent(phase, phase === since.phase ? now - since.at : 0);
  const last = data?.status?.last;

  if (phase === "refused") {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="The update didn't start">
          The server didn't install {target}. It may already have been installed by another request,
          or it can't be installed here. Details are in logs/update.log in the UserCue folder on the
          server.
        </SectionHead>
        <button type="button" className="btn-primary h-8 self-start px-3" onClick={onClose}>
          Back to updates
        </button>
      </section>
    );
  }

  if (phase === "failed" || percent === null) {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="The update didn't finish">
          {last ? resultText(last) : PHASE_TEXT.slow(target)}
        </SectionHead>
        <button type="button" className="btn-primary h-8 self-start px-3" onClick={onClose}>
          Back to updates
        </button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <SectionHead title={phase === "done" ? `Updated to ${target}` : `Updating to ${target}`}>
        {progressNote(phase)}
      </SectionHead>
      <div className="flex max-w-xl flex-col gap-2.5">
        <div
          role="progressbar"
          aria-label="Update progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          className="h-1.5 w-full overflow-hidden rounded-full bg-hover"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-[13px]" aria-live="polite">
          {PHASE_TEXT[phase](target)}
        </p>
      </div>
      <ol className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Update steps">
        {progressSteps(phase).map((step) => (
          <StepItem key={step.label} step={step} />
        ))}
      </ol>
      {phase === "slow" && (
        <button type="button" className="btn-primary h-8 self-start px-3" onClick={onClose}>
          Back to updates
        </button>
      )}
    </section>
  );
}

function StepItem({ step }: { step: ProgressStep }) {
  return (
    <li
      aria-current={step.state === "current" ? "step" : undefined}
      className="flex items-center gap-1.5 text-[12px]"
    >
      <span className="flex size-3 items-center justify-center">
        {step.state === "done" ? (
          <Check width={12} height={12} className="text-accent-text" />
        ) : (
          <span
            className={`size-1.5 rounded-full ${
              step.state === "current" ? "bg-accent motion-safe:animate-pulse" : "bg-line"
            }`}
          />
        )}
      </span>
      <span
        className={
          step.state === "upcoming" ? "text-faint" : step.state === "done" ? "text-muted" : ""
        }
      >
        {step.label}
      </span>
    </li>
  );
}
