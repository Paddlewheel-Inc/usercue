import {
  AUTOMOD_ACTION_LABELS,
  AUTOMOD_ACTIONS,
  AUTOMOD_LIMITS,
  AUTOMOD_TARGET_LABELS,
  AUTOMOD_TARGETS,
  type AutomodAction,
  type AutomodTarget,
} from "@usercue/shared";
import { type FormEvent, useState } from "react";
import { Plus, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import {
  type AutomodDraft,
  useAutomod,
  useCreateAutomodRule,
  useDeleteAutomodRule,
  useSaveAutomodDefaults,
  useUpdateAutomodRule,
} from "../../lib/automodQueries";

function AutomodForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: AutomodDraft;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (draft: AutomodDraft) => void;
  onCancel?: () => void;
}) {
  const [pattern, setPattern] = useState(initial.pattern);
  const [appliesTo, setAppliesTo] = useState<string>(initial.appliesTo);
  const [action, setAction] = useState<string>(initial.action);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      pattern,
      appliesTo: AUTOMOD_TARGETS.find((item) => item === appliesTo) ?? "all",
      action: AUTOMOD_ACTIONS.find((item) => item === action) ?? "block",
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input
        className="input font-mono"
        placeholder="\b(word|another)\b"
        aria-label="Pattern"
        value={pattern}
        maxLength={AUTOMOD_LIMITS.pattern}
        onChange={(e) => setPattern(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        required
      />
      <div className="flex flex-wrap items-center gap-2">
        <Select
          label="Check"
          value={appliesTo}
          onChange={setAppliesTo}
          options={AUTOMOD_TARGETS.map((value) => ({
            value,
            label: AUTOMOD_TARGET_LABELS[value],
          }))}
        />
        <Select
          label="When it matches"
          value={action}
          onChange={setAction}
          options={AUTOMOD_ACTIONS.map((value) => ({
            value,
            label: AUTOMOD_ACTION_LABELS[value],
          }))}
        />
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn-primary h-8 px-3" disabled={pending}>
          {!onCancel && <Plus width={12} height={12} />}
          {submitLabel}
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

function AutomodRow({
  rule,
}: {
  rule: {
    id: number;
    pattern: string;
    appliesTo: AutomodTarget;
    action: AutomodAction;
    enabled: boolean;
  };
}) {
  const update = useUpdateAutomodRule();
  const remove = useDeleteAutomodRule();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <li className="border-b py-4 last:border-0">
        <AutomodForm
          initial={rule}
          submitLabel="Save"
          pending={update.isPending}
          error={update.error}
          onSubmit={(draft) =>
            update.mutate({ id: rule.id, ...draft }, { onSuccess: () => setEditing(false) })
          }
          onCancel={() => {
            update.reset();
            setEditing(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className="flex items-start gap-3 border-b py-3.5 last:border-0">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <code className="text-[13px] break-all">{rule.pattern}</code>
        <p className="text-[12px] text-muted">
          {AUTOMOD_TARGET_LABELS[rule.appliesTo]} · {AUTOMOD_ACTION_LABELS[rule.action]}
        </p>
        <Checkbox
          checked={rule.enabled}
          disabled={update.isPending}
          onChange={(enabled) => update.mutate({ id: rule.id, enabled })}
        >
          On
        </Checkbox>
        <ErrorText error={update.error ?? remove.error} />
      </div>
      <button
        type="button"
        className="btn-quiet h-7 px-2.5"
        onClick={() => {
          update.reset();
          setEditing(true);
        }}
      >
        Edit
      </button>
      <button
        type="button"
        className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-rose-500"
        aria-label={`Delete ${rule.pattern}`}
        disabled={remove.isPending}
        onClick={() => {
          if (confirm("Delete this automod rule?")) remove.mutate(rule.id);
        }}
      >
        <Trash width={13} height={13} />
      </button>
    </li>
  );
}

export function AutomodSettings() {
  const { data, error } = useAutomod();
  const defaults = useSaveAutomodDefaults();
  const create = useCreateAutomodRule();
  const [formKey, setFormKey] = useState(0);

  if (!data) return <ErrorText error={error} />;

  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="Automod">
        Check what people write before it is posted. Rules are regular expressions and ignore upper
        and lower case. Blocked messages are never posted, and reported ones appear in Reports.
        Roles with the Skip automod permission are not checked.
      </SectionHead>
      <div>
        <Checkbox
          checked={data.defaults}
          disabled={defaults.isPending}
          onChange={(on) => defaults.mutate(on)}
        >
          Use the default list
        </Checkbox>
        <p className="pl-7 text-[12px] leading-5 text-muted">
          Blocks common English swearing, slurs, and a few scams.
        </p>
        <ErrorText error={defaults.error} />
      </div>
      <AutomodForm
        key={formKey}
        initial={{ pattern: "", appliesTo: "all", action: "block" }}
        submitLabel="Add pattern"
        pending={create.isPending}
        error={create.error}
        onSubmit={(draft) => create.mutate(draft, { onSuccess: () => setFormKey((n) => n + 1) })}
      />
      {data.rules.length > 0 && (
        <ul>
          {data.rules.map((rule) => (
            <AutomodRow key={rule.id} rule={rule} />
          ))}
        </ul>
      )}
    </section>
  );
}
