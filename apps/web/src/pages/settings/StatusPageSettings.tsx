import { STATUS_PAGE_LIMITS } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, ChevronDown, Pen, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText } from "../../components/ui";
import { timeAgo } from "../../lib/format";
import {
  useAddMonitor,
  useCheckMonitor,
  useDeleteMonitor,
  useReorderMonitors,
  useSaveStatusPage,
  useStatusPageSettings,
  useUpdateMonitor,
} from "../../lib/statusPage";

type Fields = { name: string; url: string };

const DOT = { up: "bg-emerald-500", down: "bg-rose-500", unknown: "bg-fg/25" } as const;

function MonitorForm({
  initial,
  submitLabel,
  pending,
  pendingLabel = "Saving…",
  error,
  onSubmit,
  onCancel,
}: {
  initial: Fields;
  submitLabel: string;
  pending: boolean;
  pendingLabel?: string;
  error: Error | null;
  onSubmit: (fields: Fields) => void;
  onCancel?: () => void;
}) {
  const [fields, setFields] = useState(initial);
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit({ name: fields.name.trim(), url: fields.url.trim() });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Name</span>
          <input
            className="input"
            value={fields.name}
            maxLength={STATUS_PAGE_LIMITS.name}
            required
            placeholder="Website"
            onChange={(e) => setFields({ ...fields, name: e.target.value })}
          />
        </label>
        <label className="flex min-w-[14rem] flex-[2] flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Address to check</span>
          <input
            className="input"
            type="url"
            value={fields.url}
            maxLength={STATUS_PAGE_LIMITS.url}
            required
            placeholder="https://example.com/health"
            onChange={(e) => setFields({ ...fields, url: e.target.value })}
          />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <ErrorText error={error} />
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary"
          disabled={pending || !fields.name.trim() || !fields.url.trim()}
        >
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

function PageForm({ initial }: { initial: { enabled: boolean; title: string; intro: string } }) {
  const save = useSaveStatusPage();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [title, setTitle] = useState(initial.title);
  const [intro, setIntro] = useState(initial.intro);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setEnabled(initial.enabled);
    setTitle(initial.title);
    setIntro(initial.intro);
  }, [initial.enabled, initial.title, initial.intro]);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { enabled, title, intro },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Status page">
        A public page at <Link href="/status">/status</Link> that shows whether your services are
        up, with 90 days of daily uptime. It stays hidden until you turn it on, and it never shows
        the addresses being checked.
      </SectionHead>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Show the status page and link to it in the footer
      </Checkbox>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Heading</span>
        <input
          className="input"
          value={title}
          maxLength={STATUS_PAGE_LIMITS.title}
          placeholder="System status"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Introduction</span>
        <textarea
          className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
          value={intro}
          rows={3}
          maxLength={STATUS_PAGE_LIMITS.intro}
          placeholder="Optional. For example, where to report a problem."
          onChange={(e) => setIntro(e.target.value)}
        />
      </label>
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {saved && !save.error ? (
            <>
              <Check width={12} height={12} />
              Saved
            </>
          ) : (
            "Save"
          )}
        </button>
      </div>
    </form>
  );
}

export function StatusPageSettings() {
  const { data } = useStatusPageSettings();
  const add = useAddMonitor();
  const update = useUpdateMonitor();
  const remove = useDeleteMonitor();
  const check = useCheckMonitor();
  const reorder = useReorderMonitors();
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);

  if (!data) return null;
  const monitors = data.monitors;

  function move(index: number, delta: number) {
    const ids = monitors.map((monitor) => monitor.id);
    const from = ids[index];
    const to = ids[index + delta];
    if (from === undefined || to === undefined) return;
    ids[index] = to;
    ids[index + delta] = from;
    reorder.mutate(ids);
  }

  return (
    <div className="flex flex-col gap-10">
      <PageForm initial={data} />

      <section className="flex flex-col gap-3">
        <SectionHead title="Services">
          Each address is checked every five minutes. An HTTP status below 400 counts as up, and
          redirects aren’t followed. Private and local addresses can’t be checked unless the server
          sets <code>STATUS_MONITOR_PRIVATE=true</code>.
        </SectionHead>
        {monitors.length === 0 ? (
          <p className="text-[12px] text-faint">No services yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {monitors.map((monitor, index) => (
              <li key={monitor.id} className="flex flex-col gap-3 border-b pb-3 last:border-0">
                <div className="flex items-center gap-2">
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label={`Move ${monitor.name} up`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === 0 || reorder.isPending}
                      onClick={() => move(index, -1)}
                    >
                      <ChevronDown width={12} height={12} className="rotate-180" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${monitor.name} down`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === monitors.length - 1 || reorder.isPending}
                      onClick={() => move(index, 1)}
                    >
                      <ChevronDown width={12} height={12} />
                    </button>
                  </div>
                  <span className={`size-2 shrink-0 rounded-full ${DOT[monitor.state]}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{monitor.name}</p>
                    <p className="truncate text-[11px] text-faint">
                      {monitor.url}
                      {monitor.checkedAt ? ` · checked ${timeAgo(monitor.checkedAt)}` : ""}
                      {monitor.latencyMs !== null && monitor.state === "up"
                        ? ` · ${monitor.latencyMs} ms`
                        : ""}
                    </p>
                    {monitor.error && (
                      <p className="truncate text-[11px] text-rose-500">{monitor.error}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-quiet h-7 px-2.5 text-[12px]"
                    disabled={check.isPending}
                    onClick={() => check.mutate(monitor.id)}
                  >
                    {check.isPending && check.variables === monitor.id ? "Checking…" : "Check now"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${monitor.name}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg"
                    onClick={() => setEditing(editing === monitor.id ? null : monitor.id)}
                  >
                    <Pen width={12} height={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${monitor.name}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-rose-500/10 hover:text-rose-600"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (confirm(`Remove ${monitor.name} and its uptime history?`)) {
                        remove.mutate(monitor.id);
                      }
                    }}
                  >
                    <Trash width={13} height={13} />
                  </button>
                </div>
                {editing === monitor.id && (
                  <div className="pl-6">
                    <MonitorForm
                      initial={{ name: monitor.name, url: monitor.url ?? "" }}
                      submitLabel="Save service"
                      pending={update.isPending}
                      error={update.error}
                      onCancel={() => setEditing(null)}
                      onSubmit={(fields) =>
                        update.mutate(
                          { id: monitor.id, ...fields },
                          { onSuccess: () => setEditing(null) },
                        )
                      }
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <ErrorText error={remove.error ?? reorder.error ?? check.error} />
      </section>

      {monitors.length < STATUS_PAGE_LIMITS.monitors && (
        <section className="flex flex-col gap-3">
          <SectionHead title="New service">
            The address is checked as soon as you add it. Use a page that answers quickly, such as a
            health check.
          </SectionHead>
          <MonitorForm
            key={formKey}
            initial={{ name: "", url: "" }}
            submitLabel="Add service"
            pending={add.isPending}
            pendingLabel="Checking…"
            error={add.error}
            onSubmit={(fields) => add.mutate(fields, { onSuccess: () => setFormKey((k) => k + 1) })}
          />
        </section>
      )}
    </div>
  );
}
