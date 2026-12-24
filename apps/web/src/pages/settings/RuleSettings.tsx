import { RULE_LIMITS, tagColorHex } from "@usercue/shared";
import { type FormEvent, useState } from "react";
import { Plus, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { SettingsText } from "../../components/SettingsText";
import { ErrorText } from "../../components/ui";
import {
  useBoards,
  useCreateRule,
  useDeleteRule,
  useRules,
  useSettings,
  useTags,
  useUpdateRule,
} from "../../lib/queries";
import { AutomodSettings } from "./AutomodSettings";

type Tag = { id: number; name: string; color: string };
type BoardRef = { id: number; name: string };

const ALL = "all";

interface RuleDraft {
  title: string;
  body: string;
  tagId: number | null;
  boardId: number | null;
}

function scopeOf(draft: { tagId: number | null; boardId: number | null }) {
  if (draft.tagId !== null) return `tag:${draft.tagId}`;
  if (draft.boardId !== null) return `board:${draft.boardId}`;
  return ALL;
}

function fromScope(scope: string) {
  const [kind, id] = scope.split(":");
  return {
    tagId: kind === "tag" ? Number(id) : null,
    boardId: kind === "board" ? Number(id) : null,
  };
}

function RuleForm({
  initial,
  tags,
  boards,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: RuleDraft;
  tags: Tag[];
  boards: BoardRef[];
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (draft: RuleDraft) => void;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [scope, setScope] = useState(scopeOf(initial));

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ title, body, ...fromScope(scope) });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input
        className="input"
        placeholder="Rule, for example “Search before you post”"
        value={title}
        maxLength={RULE_LIMITS.title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      <textarea
        className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
        placeholder="Details (optional)"
        value={body}
        maxLength={RULE_LIMITS.body}
        rows={3}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-muted">Applies to</span>
        <Select
          label="Rule applies to"
          value={scope}
          onChange={setScope}
          options={[
            { value: ALL, label: "Every suggestion" },
            ...boards.map((board) => ({
              value: `board:${board.id}`,
              label: `${board.name} board`,
            })),
            ...tags.map((tag) => ({
              value: `tag:${tag.id}`,
              label: tag.name,
              icon: (
                <span
                  className="size-2 rounded-full"
                  style={{ background: tagColorHex(tag.color) }}
                />
              ),
            })),
          ]}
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

function RuleRow({
  rule,
  tags,
  boards,
  editing,
  pending,
  onEdit,
  onCancel,
  onSave,
  onDelete,
  error,
}: {
  rule: { id: number; title: string; body: string; tagId: number | null; boardId: number | null };
  tags: Tag[];
  boards: BoardRef[];
  editing: boolean;
  pending: boolean;
  error: Error | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (draft: RuleDraft) => void;
  onDelete: () => void;
}) {
  const tag = tags.find((item) => item.id === rule.tagId);
  const board = boards.find((item) => item.id === rule.boardId);

  if (editing) {
    return (
      <li className="border-b py-4 last:border-0">
        <RuleForm
          initial={rule}
          tags={tags}
          boards={boards}
          submitLabel="Save"
          pending={pending}
          error={error}
          onSubmit={onSave}
          onCancel={onCancel}
        />
      </li>
    );
  }

  return (
    <li className="flex items-start gap-3 border-b py-3.5 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] font-medium">{rule.title}</span>
          <span className="inline-flex h-4 items-center gap-1 rounded-full bg-hover px-1.5 text-[10px] font-medium text-muted">
            {tag && (
              <span
                className="size-1.5 rounded-full"
                style={{ background: tagColorHex(tag.color) }}
              />
            )}
            {tag ? tag.name : board ? `${board.name} board` : "Every suggestion"}
          </span>
        </p>
        {rule.body && (
          <p className="mt-1 text-[12px] leading-5 whitespace-pre-line text-muted">{rule.body}</p>
        )}
      </div>
      <button type="button" className="btn-quiet h-7 px-2.5" onClick={onEdit}>
        Edit
      </button>
      <button
        type="button"
        className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-rose-500"
        aria-label={`Delete ${rule.title}`}
        disabled={pending}
        onClick={onDelete}
      >
        <Trash width={13} height={13} />
      </button>
    </li>
  );
}

export function RuleSettings() {
  const { data, isLoading, error } = useRules();
  const rules = data ?? [];
  const { data: tags = [] } = useTags();
  const { data: boards = [] } = useBoards();
  const { data: settings } = useSettings();
  const create = useCreateRule();
  const update = useUpdateRule();
  const remove = useDeleteRule();
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);

  const tagRules = rules.some((rule) => rule.tagId !== null);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <SectionHead title="Suggestion rules">
          People have to agree to these before they can post a suggestion. Add rules for every
          suggestion, or rules that only show up on one board or when someone picks a particular
          tag. Team members and API keys skip them.
        </SectionHead>
        <RuleForm
          key={formKey}
          initial={{ title: "", body: "", tagId: null, boardId: null }}
          tags={tags}
          boards={boards}
          submitLabel="Add rule"
          pending={create.isPending}
          error={create.error}
          onSubmit={(draft) => create.mutate(draft, { onSuccess: () => setFormKey((n) => n + 1) })}
        />
      </section>

      {tagRules && settings && !settings.customerTags && (
        <p className="text-[12px] text-amber-500">
          <SettingsText text="Tag rules only apply while people can choose a tag. Turn that on in Settings, Tags." />
        </p>
      )}

      <section className="flex flex-col">
        {isLoading && <p className="text-[12px] text-muted">Loading rules…</p>}
        {!data && <ErrorText error={error} />}
        {data?.length === 0 && <p className="text-[12px] text-faint">No rules yet.</p>}
        {rules.length > 0 && (
          <ul>
            {rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                tags={tags}
                boards={boards}
                editing={editing === rule.id}
                pending={update.isPending || remove.isPending}
                error={update.variables?.id === rule.id ? update.error : null}
                onEdit={() => setEditing(rule.id)}
                onCancel={() => setEditing(null)}
                onSave={(draft) =>
                  update.mutate({ id: rule.id, ...draft }, { onSuccess: () => setEditing(null) })
                }
                onDelete={() => {
                  if (confirm(`Delete the rule “${rule.title}”?`)) remove.mutate(rule.id);
                }}
              />
            ))}
          </ul>
        )}
        <ErrorText error={remove.error} />
      </section>

      <AutomodSettings />
    </div>
  );
}
