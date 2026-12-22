import { type FormEvent, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText } from "../../components/ui";
import {
  useBackupStatus,
  useDownloadBackup,
  useEmailSetupLinks,
  useRestoreBackup,
  useSetupLinks,
} from "../../lib/backupQueries";

const COUNT_LABELS: Record<string, [string, string]> = {
  posts: ["request", "requests"],
  comments: ["comment", "comments"],
  changelog_entries: ["changelog update", "changelog updates"],
  tasks: ["task", "tasks"],
  boards: ["custom board", "custom boards"],
  tags: ["tag", "tags"],
  board_fields: ["form field", "form fields"],
  settings: ["changed setting", "changed settings"],
  roles: ["custom role", "custom roles"],
  workflow: ["custom workflow", "custom workflows"],
  users: ["other account", "other accounts"],
};

function megabytes(bytes: number) {
  const mb = bytes / 1_000_000;
  return mb < 0.1 ? "under 0.1 MB" : `${mb.toFixed(1)} MB`;
}

export function BackupSettings() {
  const { data: status, isLoading, error } = useBackupStatus();
  const download = useDownloadBackup();
  const [withUploads, setWithUploads] = useState(false);

  if (isLoading) return <p className="py-4 text-[12px] text-muted">Loading…</p>;
  if (!status) return <ErrorText error={error} />;

  if (!status.canManage) {
    return (
      <section className="flex flex-col gap-3">
        <SectionHead title="Backups">
          Download everything in this workspace as one file, or restore it from one.
        </SectionHead>
        <p className="rounded-2xl bg-hover/60 px-4 py-8 text-center text-[12px] text-muted">
          Only owners can download or restore backups.
        </p>
      </section>
    );
  }

  const href = `/api/backup${withUploads ? "?uploads=true" : ""}`;

  return (
    <div className="flex flex-col gap-10">
      {status.passwords.pending > 0 && <RestoredAccounts passwords={status.passwords} />}
      <section className="flex flex-col gap-3">
        <SectionHead title="Download a backup">
          One file with your boards, requests, comments, votes, tags, workflow, changelog, tasks,
          roles, people, and settings. Passwords, sessions, API keys, and integration secrets are
          never included. People restored from a backup sign in again with their provider or reset
          their password.
        </SectionHead>
        <Checkbox checked={withUploads} onChange={setWithUploads}>
          Include uploaded images and videos ({status.uploads.files}{" "}
          {status.uploads.files === 1 ? "file" : "files"}, {megabytes(status.uploads.bytes)}). The
          backup is then a zip file.
        </Checkbox>
        <div>
          <button
            type="button"
            className="btn-primary h-9"
            disabled={download.isPending}
            onClick={() => download.mutate(href)}
          >
            Download backup
          </button>
        </div>
        <ErrorText error={download.error} />
      </section>
      <RestoreBackup empty={status.empty} counts={status.counts} />
    </div>
  );
}

function RestoreBackup({ empty, counts }: { empty: boolean; counts: Record<string, number> }) {
  const restore = useRestoreBackup();
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState("");
  const ready = file !== null && (empty || confirm === "replace");
  const existing = Object.entries(counts).filter(([, n]) => n > 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || !ready) return;
    restore.mutate({ file, replace: !empty }, { onSuccess: () => window.location.reload() });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Restore from a backup">
        Load a backup file from this or another UserCue workspace. IDs and links between items are
        kept. You stay signed in as an owner.
      </SectionHead>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Backup file</span>
        <input
          type="file"
          accept=".json,.zip,application/json,application/zip"
          className="text-[12px] file:mr-3 file:h-8 file:rounded-full file:border-0 file:bg-hover file:px-3 file:text-[12px] file:text-fg"
          onChange={(e) => {
            setConfirm("");
            setFile(e.target.files?.[0] ?? null);
          }}
        />
      </label>
      {!empty && (
        <div className="flex flex-col gap-3 rounded-2xl bg-rose-500/5 px-4 py-3">
          <p className="text-[12px] text-muted">
            This workspace is not empty. Restoring replaces{" "}
            {existing
              .map(([table, n]) => {
                if (table === "other") return "other saved content or setup";
                const [one, many] = COUNT_LABELS[table] ?? [table, table];
                return `${n} ${n === 1 ? one : many}`;
              })
              .join(", ")}{" "}
            with the backup. This cannot be undone, so download a backup first.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="px-1 text-[12px] text-muted">
              Type <code className="font-medium text-fg">replace</code> to confirm.
            </span>
            <input
              className="input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-label="Type replace to confirm"
            />
          </label>
        </div>
      )}
      <div className="flex items-center gap-2">
        <ErrorText error={restore.error} />
        <div className="flex-1" />
        <button
          type="submit"
          className={
            empty
              ? "btn-primary"
              : "inline-flex h-9 items-center rounded-full bg-rose-600 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-50"
          }
          disabled={!ready || restore.isPending}
        >
          {restore.isPending ? "Restoring…" : empty ? "Restore backup" : "Replace and restore"}
        </button>
      </div>
    </form>
  );
}

function csvCell(raw: string) {
  const value = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function downloadCsv(name: string, rows: string[][]) {
  const text = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function RestoredAccounts({
  passwords,
}: {
  passwords: { pending: number; emailed: number; canEmail: boolean };
}) {
  const email = useEmailSetupLinks();
  const links = useSetupLinks();
  const { pending, emailed, canEmail } = passwords;
  const sent = email.data;

  function download() {
    links.mutate(undefined, {
      onSuccess: (data) =>
        downloadCsv("usercue-password-links.csv", [
          ["Name", "Email", "Link"],
          ...data.links.map((item) => [item.name, item.email, item.url]),
        ]),
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-accent-soft px-4 py-3.5">
      <SectionHead title="Restored accounts need a password">
        {pending} {pending === 1 ? "person" : "people"} from the backup can’t sign in until they set
        a password, because passwords are never in backups. People who sign in with a connected
        account don’t need one.
        {emailed > 0 && ` ${emailed} already got an email.`}
      </SectionHead>
      {canEmail ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary h-8 px-3"
            disabled={email.isPending}
            onClick={() => email.mutate()}
          >
            {email.isPending ? "Sending…" : "Email reset links"}
          </button>
          <span className="text-[12px] text-muted">
            Each link works once, for 7 days. Sending again replaces earlier links.
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary h-8 px-3"
            disabled={links.isPending}
            onClick={download}
          >
            {links.isPending ? "Creating links…" : "Download reset links"}
          </button>
          <span className="text-[12px] text-muted">
            Email is not set up, so share each link yourself. Each works once, for 7 days.
            Downloading again replaces earlier links.
          </span>
        </div>
      )}
      {sent && (
        <p className="text-[12px] text-muted">
          Sent {sent.sent}.
          {sent.limited > 0 &&
            ` ${sent.limited} waiting because of the email limit. Try again later.`}
          {sent.failed > 0 && ` ${sent.failed} could not be sent.`}
        </p>
      )}
      <ErrorText error={email.error ?? links.error} />
    </section>
  );
}
