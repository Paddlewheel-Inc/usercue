import { RELEASE_LIMITS } from "@usercue/shared";
import { type FormEvent, useState } from "react";
import { Link } from "wouter";
import { Pen, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import { useChangelog } from "../../lib/queries";
import {
  type ReleaseInput,
  releaseWhen,
  useCreateRelease,
  useDeleteRelease,
  useReleases,
  useReleasesPage,
  useUpdateRelease,
} from "../../lib/releases";

const EMPTY: ReleaseInput = {
  name: "",
  description: "",
  targetDate: null,
  released: false,
  changelogId: null,
};

function ReleaseForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: ReleaseInput;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: ReleaseInput) => void;
  onCancel?: () => void;
}) {
  const [fields, setFields] = useState(initial);
  const { data: changelog } = useChangelog(true, true);
  const entries = changelog?.entries ?? [];
  const set = (patch: Partial<ReleaseInput>) => setFields((current) => ({ ...current, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit({ ...fields, name: fields.name.trim(), description: fields.description.trim() });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[8rem] flex-1 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Name</span>
          <input
            className="input"
            value={fields.name}
            maxLength={RELEASE_LIMITS.name}
            required
            placeholder="v2.1"
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label className="flex min-w-[10rem] flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Target date</span>
          <input
            className="input"
            type="date"
            value={fields.targetDate ?? ""}
            onChange={(e) => set({ targetDate: e.target.value || null })}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Description</span>
        <textarea
          className="input h-auto min-h-16 resize-none rounded-2xl py-2.5 leading-5"
          value={fields.description}
          rows={2}
          maxLength={RELEASE_LIMITS.description}
          placeholder="Optional. What this version is about."
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <Checkbox checked={fields.released} onChange={(released) => set({ released })}>
          Released
        </Checkbox>
        {entries.length > 0 && (
          <div className="flex min-w-[12rem] items-center gap-2">
            <span className="text-[11px] text-muted">Changelog</span>
            <Select
              label="Changelog update"
              value={fields.changelogId ? String(fields.changelogId) : "0"}
              options={[
                { value: "0", label: "None" },
                ...entries.map((entry) => ({ value: String(entry.id), label: entry.title })),
              ]}
              onChange={(value) => set({ changelogId: value === "0" ? null : Number(value) })}
            />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <ErrorText error={error} />
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={pending || !fields.name.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

export function ReleaseSettings() {
  const { data } = useReleases();
  const page = useReleasesPage();
  const create = useCreateRelease();
  const update = useUpdateRelease();
  const remove = useDeleteRelease();
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);

  if (!data) return null;
  const releases = data.releases;

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <SectionHead title="Releases">
          Group suggestions into versions so people can see what’s coming next and what shipped
          where. Plan a suggestion for a release from its Release field. The public timeline is at{" "}
          <Link href="/releases">/releases</Link>.
        </SectionHead>
        <Checkbox
          checked={data.enabled}
          disabled={page.isPending}
          onChange={(enabled) => page.mutate(enabled)}
        >
          Show the releases timeline and each suggestion’s release to everyone
        </Checkbox>
        <ErrorText error={page.error} />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Versions">
          Unreleased versions are listed by target date. Link a changelog update once a version
          ships.
        </SectionHead>
        {releases.length === 0 ? (
          <p className="text-[12px] text-faint">No releases yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {releases.map((release) => (
              <li key={release.id} className="flex flex-col gap-3 border-b pb-3 last:border-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`size-2 shrink-0 rounded-full ${release.releasedAt ? "bg-emerald-500" : "bg-accent"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{release.name}</p>
                    <p className="truncate text-[11px] text-faint">
                      {releaseWhen(release)} ·{" "}
                      {release.postCount === 1
                        ? "1 suggestion"
                        : `${release.postCount} suggestions`}
                      {release.changelog ? ` · ${release.changelog.title}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Edit ${release.name}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg"
                    onClick={() => setEditing(editing === release.id ? null : release.id)}
                  >
                    <Pen width={12} height={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${release.name}`}
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-rose-500/10 hover:text-rose-600"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (
                        confirm(`Delete ${release.name}? Its suggestions stay, without a release.`)
                      ) {
                        remove.mutate(release.id);
                      }
                    }}
                  >
                    <Trash width={13} height={13} />
                  </button>
                </div>
                {editing === release.id && (
                  <div className="pl-4">
                    <ReleaseForm
                      initial={{
                        name: release.name,
                        description: release.description,
                        targetDate: release.targetDate,
                        released: Boolean(release.releasedAt),
                        changelogId: release.changelog?.id ?? null,
                      }}
                      submitLabel="Save release"
                      pending={update.isPending}
                      error={update.error}
                      onCancel={() => setEditing(null)}
                      onSubmit={(input) =>
                        update.mutate(
                          { id: release.id, ...input },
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
        <ErrorText error={remove.error} />
      </section>

      {releases.length < RELEASE_LIMITS.releases && (
        <section className="flex flex-col gap-3">
          <SectionHead title="New release">Name it the way your users know it.</SectionHead>
          <ReleaseForm
            key={formKey}
            initial={EMPTY}
            submitLabel="Add release"
            pending={create.isPending}
            error={create.error}
            onSubmit={(input) =>
              create.mutate(input, { onSuccess: () => setFormKey((key) => key + 1) })
            }
          />
        </section>
      )}
    </div>
  );
}
