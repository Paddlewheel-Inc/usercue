import {
  DEFAULT_WORKFLOW,
  ROADMAP_CATEGORIES,
  ROADMAP_DEFAULTS,
  ROADMAP_HINTS,
  ROADMAP_LIMITS,
  STATUS_LABELS,
  STATUSES,
  WORKFLOW_ICON_GROUPS,
  WORKFLOW_ICON_LABELS,
  type WorkflowStatus,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { CustomIconChoices } from "../components/CustomIcons";
import { Check, Plus } from "../components/icons";
import { Select } from "../components/Select";
import { Checkbox, ErrorText, useToast } from "../components/ui";
import { WorkflowGlyph } from "../components/WorkflowIcon";
import { useRoadmapPage, useSaveRoadmapPage, useSaveWorkflow, useWorkflow } from "../lib/workflow";

const COLORS = [
  "#a8a29e",
  "#eab308",
  "#fb923c",
  "#fb7185",
  "#a78bfa",
  "#60a5fa",
  "#2dd4bf",
  "#4ade80",
];

function StatusEditor({
  status,
  hidden = false,
  onClose,
}: {
  status?: WorkflowStatus;
  hidden?: boolean;
  onClose: () => void;
}) {
  const save = useSaveWorkflow();
  const [secret, setSecret] = useState(status?.private ?? hidden);
  const [name, setName] = useState(status?.name ?? "");
  const [icon, setIcon] = useState<WorkflowStatus["icon"]>(status?.icon ?? "circle");
  const [color, setColor] = useState(status?.color ?? "#eab308");
  const [category, setCategory] = useState(status?.category ?? "planned");
  const [roadmapChoice, setRoadmapChoice] = useState<boolean | null>(status?.roadmap ?? null);
  const [description, setDescription] = useState(status?.description ?? "");
  const onRoadmap = roadmapChoice ?? ROADMAP_CATEGORIES.includes(category);
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      {
        id: status?.id,
        name: name.trim(),
        icon,
        color,
        category: secret && !status ? "open" : category,
        private: secret,
        ...(secret ? {} : { roadmap: onRoadmap, description: description.trim() }),
      },
      { onSuccess: onClose },
    );
  }
  return (
    <form onSubmit={submit} className="card flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2 text-[13px] font-medium">
        <WorkflowGlyph icon={icon} color={color} size={18} />
        {name.trim() || "New status"}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] text-muted">Name</span>
        <input
          autoFocus
          className="input"
          value={name}
          maxLength={40}
          required
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. In review"
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[11px] text-muted">Icon</legend>
        {WORKFLOW_ICON_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-2">
            <span className="text-[10px] font-medium text-faint">{group.label}</span>
            <div className="flex flex-wrap gap-1.5">
              {group.icons.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-label={WORKFLOW_ICON_LABELS[item]}
                  aria-pressed={icon === item}
                  title={WORKFLOW_ICON_LABELS[item]}
                  onClick={() => setIcon(item)}
                  className={`inline-flex size-9 items-center justify-center rounded-xl border transition-colors ${icon === item ? "border-accent-text/50 bg-accent-soft" : "border-transparent bg-hover/60 hover:bg-hover"}`}
                >
                  <WorkflowGlyph icon={item} color={color} size={18} />
                </button>
              ))}
            </div>
          </div>
        ))}
        <CustomIconChoices
          selected={icon}
          onPick={(url) => setIcon(url as WorkflowStatus["icon"])}
        />
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[11px] text-muted">Colour</legend>
        <div className="flex flex-wrap items-center gap-2">
          {COLORS.map((item) => (
            <button
              key={item}
              type="button"
              aria-label={`Use ${item}`}
              aria-pressed={color === item}
              onClick={() => setColor(item)}
              className="inline-flex size-7 items-center justify-center rounded-full border border-line"
              style={{ background: item }}
            >
              {color === item && <Check className="text-black/75" width={13} height={13} />}
            </button>
          ))}
          <label className="inline-flex items-center gap-2 text-[11px] text-muted">
            <input
              type="color"
              aria-label="Custom status colour"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="size-7 cursor-pointer overflow-hidden rounded-lg border border-line bg-transparent p-0.5"
            />
            Custom
          </label>
        </div>
      </fieldset>
      <Checkbox checked={secret} onChange={setSecret}>
        <span className="flex flex-col gap-0.5">
          <span>Private status</span>
          <span className="text-[11px] text-muted">
            Only staff see it. Set it next to a post&apos;s public status, for example
            Investigating.
          </span>
        </span>
      </Checkbox>
      {!status && !secret && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] text-muted">Stage</span>
          <Select
            label="Stage"
            value={category}
            options={STATUSES.map((item) => ({ value: item, label: STATUS_LABELS[item] ?? item }))}
            onChange={setCategory}
          />
          <span className="text-[11px] text-muted">
            Sets what the status means, for example when a suggestion counts as shipped. Planned
            statuses also follow your assignment settings.
          </span>
        </div>
      )}
      {!secret && (
        <div className="flex flex-col gap-3">
          <Checkbox checked={onRoadmap} onChange={setRoadmapChoice}>
            <span className="flex flex-col gap-0.5">
              <span>Show on the roadmap</span>
              <span className="text-[11px] text-muted">
                This status gets its own column on the public roadmap.
              </span>
            </span>
          </Checkbox>
          {onRoadmap && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] text-muted">Column description</span>
              <input
                className="input"
                value={description}
                maxLength={ROADMAP_LIMITS.description}
                placeholder={ROADMAP_HINTS[category]}
                onChange={(e) => setDescription(e.target.value)}
              />
              <span className="text-[11px] text-muted">
                Shown under the status name on the roadmap. Leave it empty to use the default.
              </span>
            </label>
          )}
        </div>
      )}
      <ErrorText error={save.error} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-quiet" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" type="submit" disabled={save.isPending || !name.trim()}>
          {save.isPending ? "Saving…" : status ? "Save status" : "Add status"}
        </button>
      </div>
    </form>
  );
}

function StatusList({
  statuses,
  editing,
  setEditing,
}: {
  statuses: WorkflowStatus[];
  editing: string | null;
  setEditing: (id: string | null) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      {statuses.map((status) => (
        <div key={status.id}>
          <button
            type="button"
            onClick={() => setEditing(status.id)}
            className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-hover"
            aria-label={`Edit ${status.name}`}
          >
            <span className="inline-flex size-8 items-center justify-center rounded-xl bg-hover/70">
              <WorkflowGlyph icon={status.icon} color={status.color} size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{status.name}</span>
              <span className="block text-[11px] text-muted">
                {status.private
                  ? "Staff only"
                  : `${DEFAULT_WORKFLOW.find((item) => item.id === status.category)?.name} stage${status.roadmap ? " · On the roadmap" : ""}`}
              </span>
            </span>
            <span className="text-[12px] text-muted">Edit</span>
          </button>
          {editing === status.id && (
            <StatusEditor key={status.id} status={status} onClose={() => setEditing(null)} />
          )}
        </div>
      ))}
    </div>
  );
}

function RoadmapPageSettings() {
  const { data } = useRoadmapPage();
  const save = useSaveRoadmapPage();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  useEffect(() => {
    if (!data?.custom) return;
    setTitle(data.title === ROADMAP_DEFAULTS.title ? "" : data.title);
    setIntro(data.intro === ROADMAP_DEFAULTS.intro ? "" : data.intro);
  }, [data]);
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { title: title.trim(), intro: intro.trim() },
      { onSuccess: () => toast({ message: "Roadmap page saved." }) },
    );
  }
  if (!data) return null;
  return (
    <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Roadmap page</h2>
        <p className="mt-1 text-[12px] text-muted">
          The heading and line of text above the roadmap columns. Leave them empty to use the
          defaults.
        </p>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] text-muted">Heading</span>
        <input
          className="input"
          value={title}
          maxLength={ROADMAP_LIMITS.title}
          placeholder={ROADMAP_DEFAULTS.title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] text-muted">Introduction</span>
        <input
          className="input"
          value={intro}
          maxLength={ROADMAP_LIMITS.intro}
          placeholder={ROADMAP_DEFAULTS.intro}
          onChange={(e) => setIntro(e.target.value)}
        />
      </label>
      <ErrorText error={save.error} />
      <button className="btn-primary self-start" type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save roadmap page"}
      </button>
    </form>
  );
}

export function WorkflowSettings() {
  const { statuses, privateStatuses, isLoading, error } = useWorkflow();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-[13px] font-medium">The pile, your way</h2>
        <p className="mt-1 text-[12px] text-muted">
          Give each step a name, colour, and a little character. Your icons appear wherever a status
          is shown.
        </p>
      </div>
      <ErrorText error={error} />
      {!isLoading && <StatusList statuses={statuses} editing={editing} setEditing={setEditing} />}
      {editing === "new" ? (
        <StatusEditor key="new" onClose={() => setEditing(null)} />
      ) : (
        <button type="button" className="btn-quiet self-start" onClick={() => setEditing("new")}>
          <Plus /> Add status
        </button>
      )}
      <div className="mt-6">
        <h2 className="text-[13px] font-medium">Private statuses</h2>
        <p className="mt-1 text-[12px] text-muted">
          Internal labels only staff see. A post keeps its public status and can carry one private
          status too, so you can track things like Investigating without telling anyone.
        </p>
      </div>
      {!isLoading && privateStatuses.length > 0 && (
        <StatusList statuses={privateStatuses} editing={editing} setEditing={setEditing} />
      )}
      {editing === "new-private" ? (
        <StatusEditor key="new-private" hidden onClose={() => setEditing(null)} />
      ) : (
        <button
          type="button"
          className="btn-quiet self-start"
          onClick={() => setEditing("new-private")}
        >
          <Plus /> Add private status
        </button>
      )}
      <RoadmapPageSettings />
    </section>
  );
}
