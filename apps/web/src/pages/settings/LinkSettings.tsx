import { LINK_LIMITS, linkUrlError } from "@usercue/shared";
import { type FormEvent, useState } from "react";
import { IconPicker, IconPreview } from "../../components/CustomIcons";
import { ChevronDown, Pen, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { ErrorText } from "../../components/ui";
import {
  type SiteLinkFields,
  useCreateLink,
  useDeleteLink,
  useManageLinks,
  useReorderLinks,
  useUpdateLink,
} from "../../lib/customize";

const PLACEMENTS = [
  { value: "public", label: "Public site" },
  { value: "staff", label: "Staff dashboard" },
] as const;

const EMPTY: SiteLinkFields = { label: "", url: "", icon: "", placement: "public" };

function LinkForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: SiteLinkFields;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (fields: SiteLinkFields) => void;
  onCancel?: () => void;
}) {
  const [fields, setFields] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<SiteLinkFields>) =>
    setFields((current) => ({ ...current, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const url = fields.url.trim();
    const invalid = linkUrlError(url);
    setProblem(invalid);
    if (invalid) return;
    onSubmit({ ...fields, label: fields.label.trim(), url });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Label</span>
          <input
            className="input"
            value={fields.label}
            maxLength={LINK_LIMITS.label}
            required
            placeholder="Status page"
            onChange={(e) => set({ label: e.target.value })}
          />
        </label>
        <label className="flex min-w-[14rem] flex-[2] flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Address</span>
          <input
            className="input"
            type="url"
            value={fields.url}
            maxLength={LINK_LIMITS.url}
            required
            placeholder="https://status.example.com"
            onChange={(e) => set({ url: e.target.value })}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Show on</span>
          <Select
            label="Show on"
            value={fields.placement}
            options={PLACEMENTS}
            onChange={(placement) => set({ placement })}
          />
        </div>
        <button
          type="button"
          className="btn-quiet h-8 gap-1.5 px-3"
          aria-expanded={picking}
          onClick={() => setPicking(!picking)}
        >
          <IconPreview icon={fields.icon} size={14} />
          {fields.icon ? "Change icon" : "Add icon"}
        </button>
      </div>
      {picking && (
        <IconPicker
          value={fields.icon}
          onPick={(icon) => {
            set({ icon });
            setPicking(false);
          }}
        />
      )}
      <div className="flex items-center gap-2">
        <ErrorText error={problem ? new Error(problem) : error} />
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary"
          disabled={pending || !fields.label.trim() || !fields.url.trim()}
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

export function LinkSettings() {
  const { data: links = [] } = useManageLinks();
  const create = useCreateLink();
  const update = useUpdateLink();
  const remove = useDeleteLink();
  const reorder = useReorderLinks();
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);

  function move(index: number, delta: number) {
    const ids = links.map((link) => link.id);
    const from = ids[index];
    const to = ids[index + delta];
    if (from === undefined || to === undefined) return;
    ids[index] = to;
    ids[index + delta] = from;
    reorder.mutate(ids);
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <SectionHead title="Links">
          Shortcuts to other sites. Public links appear in the site navigation for everyone. Staff
          links appear only in the workspace sidebar. Visitors confirm before they leave for another
          site.
        </SectionHead>
        {links.length === 0 ? (
          <p className="text-[12px] text-faint">No links yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {links.map((link, index) => (
              <li key={link.id} className="flex flex-col gap-3 border-b pb-3 last:border-0">
                <div className="flex items-center gap-2">
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label={`Move ${link.label} up`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === 0 || reorder.isPending}
                      onClick={() => move(index, -1)}
                    >
                      <ChevronDown width={12} height={12} className="rotate-180" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${link.label} down`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === links.length - 1 || reorder.isPending}
                      onClick={() => move(index, 1)}
                    >
                      <ChevronDown width={12} height={12} />
                    </button>
                  </div>
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-hover/60">
                    <IconPreview icon={link.icon} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{link.label}</p>
                    <p className="truncate text-[11px] text-faint">{link.url}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">
                    {link.placement === "staff" ? "Staff" : "Public"}
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit ${link.label}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg"
                    onClick={() => setEditing(editing === link.id ? null : link.id)}
                  >
                    <Pen width={12} height={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${link.label}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-rose-500/10 hover:text-rose-600"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (confirm(`Delete the ${link.label} link?`)) remove.mutate(link.id);
                    }}
                  >
                    <Trash width={13} height={13} />
                  </button>
                </div>
                {editing === link.id && (
                  <div className="pl-6">
                    <LinkForm
                      initial={link}
                      submitLabel="Save link"
                      pending={update.isPending}
                      error={update.error}
                      onCancel={() => setEditing(null)}
                      onSubmit={(fields) =>
                        update.mutate(
                          { id: link.id, ...fields },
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
        <ErrorText error={remove.error ?? reorder.error} />
      </section>

      {links.length < LINK_LIMITS.count && (
        <section className="flex flex-col gap-3">
          <SectionHead title="New link">Only http and https addresses work.</SectionHead>
          <LinkForm
            key={formKey}
            initial={EMPTY}
            submitLabel="Add link"
            pending={create.isPending}
            error={create.error}
            onSubmit={(fields) =>
              create.mutate(fields, { onSuccess: () => setFormKey((value) => value + 1) })
            }
          />
        </section>
      )}
    </div>
  );
}
