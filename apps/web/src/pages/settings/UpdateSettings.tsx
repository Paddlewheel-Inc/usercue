import type { UpdateRelease, UpdateStatus, UpdatesResponse } from "@usercue/shared";
import { type ReactNode, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import { timeAgo } from "../../lib/format";
import { useRequestUpdate, useSaveSchedule, useUpdateStatus } from "../../lib/updateQueries";
import {
  browserTimeZone,
  formatWindow,
  hourOptions,
  type ProgressPhase,
  progressPhase,
  resultText,
  timeZoneOptions,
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
  const [tracking, setTracking] = useState<{ target: string; startedAt: number } | null>(null);
  const query = useUpdateStatus({ polling: tracking !== null });
  const { data, isLoading, error } = query;

  if (isLoading) return <p className="py-4 text-[12px] text-muted">Loading…</p>;
  if (tracking) {
    return (
      <UpdateProgress
        target={tracking.target}
        startedAt={tracking.startedAt}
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
        onStarted={(target) => setTracking({ target, startedAt: Date.now() })}
      />
      <ScheduleSection data={data} status={data.status} />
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

function VersionSection({
  data,
  status,
  onStarted,
}: {
  data: UpdatesResponse;
  status: UpdateStatus;
  onStarted: (target: string) => void;
}) {
  const request = useRequestUpdate();
  const latest = status.latest;
  const busy = status.state !== "idle" || data.pending.update !== null;

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Version">
        Updates install stable releases only. A backup is taken first, and if the new version
        doesn't start, the server goes back to it.
      </SectionHead>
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
          ) : (
            <span>
              You're on the newest release.{" "}
              <span className="text-muted">
                Checked {timeAgo(Math.floor(Date.parse(status.checkedAt) / 1000))}.
              </span>
            </span>
          )}
        </dd>
      </dl>
      {latest && data.canManage && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            className="btn-primary h-9 self-start px-4"
            disabled={busy || request.isPending}
            onClick={() =>
              request.mutate(latest.version, { onSuccess: () => onStarted(latest.version) })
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

function ScheduleSection({ data, status }: { data: UpdatesResponse; status: UpdateStatus }) {
  const schedule = status.schedule;
  const save = useSaveSchedule();
  const [enabled, setEnabled] = useState(schedule.enabled);
  const [start, setStart] = useState(schedule.start);
  const [end, setEnd] = useState(schedule.end);
  const [timeZone, setTimeZone] = useState(
    schedule.enabled || schedule.timeZone !== "UTC" ? schedule.timeZone : browserTimeZone(),
  );
  const zones = timeZoneOptions(timeZone).map((value) => ({ value, label: value }));
  const changed =
    enabled !== schedule.enabled ||
    start !== schedule.start ||
    end !== schedule.end ||
    timeZone !== schedule.timeZone;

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
        <p className="text-[13px]">
          {schedule.enabled ? `On, between ${formatWindow(schedule)}` : "Off"}
        </p>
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
        <div className="w-28">
          <Select
            label="From"
            value={start}
            options={HOURS}
            disabled={!enabled}
            onChange={setStart}
          />
        </div>
        <div className="w-28">
          <Select label="Until" value={end} options={HOURS} disabled={!enabled} onChange={setEnd} />
        </div>
        <div className="w-64">
          <Select
            label="Time zone"
            value={timeZone}
            options={zones}
            disabled={!enabled}
            onChange={setTimeZone}
          />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn-primary h-8 px-3"
          disabled={!changed || save.isPending}
          onClick={() => save.mutate({ enabled, start, end, timeZone })}
        >
          Save
        </button>
        {data.pending.schedule && (
          <span className="text-[12px] text-muted">The server applies this within a minute.</span>
        )}
      </div>
      <ErrorText error={save.error} />
    </section>
  );
}

const PHASE_TEXT: Record<Exclude<ProgressPhase, "failed">, (target: string) => string> = {
  waiting: () => "Waiting for the server to start the update…",
  updating: (target) =>
    `Updating to ${target}. UserCue will be unavailable for a couple of minutes.`,
  done: (target) => `Updated to ${target}. Reloading…`,
  slow: () =>
    "This is taking longer than expected. The server keeps a log in logs/update.log in the UserCue folder.",
};

function UpdateProgress({
  target,
  startedAt,
  reachable,
  data,
  onClose,
}: {
  target: string;
  startedAt: number;
  reachable: boolean;
  data: UpdatesResponse | null;
  onClose: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 3000);
    return () => clearInterval(timer);
  }, []);
  const phase = progressPhase({
    reachable,
    running: data?.running ?? null,
    status: data?.status ?? null,
    target,
    startedAt,
    now,
  });
  useEffect(() => {
    if (phase === "done") window.location.reload();
  }, [phase]);
  const last = data?.status?.last;

  return (
    <section className="flex flex-col gap-3" aria-live="polite">
      <SectionHead title="Updating UserCue">Please keep this page open.</SectionHead>
      <p className="text-[13px]">
        {phase !== "failed"
          ? PHASE_TEXT[phase](target)
          : last
            ? resultText(last)
            : PHASE_TEXT.slow(target)}
      </p>
      {(phase === "failed" || phase === "slow") && (
        <button type="button" className="btn-primary h-8 self-start px-3" onClick={onClose}>
          Back to updates
        </button>
      )}
    </section>
  );
}
