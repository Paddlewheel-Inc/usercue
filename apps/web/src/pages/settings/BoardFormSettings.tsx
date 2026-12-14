import {
  FIELD_KIND_LABELS,
  FIELD_KINDS,
  FIELD_LIMITS,
  type FieldKind,
  LIMITS,
  patternTokens,
} from "@usercue/shared";
import { type FormEvent, useState } from "react";
import { AutoTextarea } from "../../components/AutoTextarea";
import { ChevronDown, Plus, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import type { BoardForm } from "../../lib/api";
import { useBoardForm, useBoards, useSaveBoardForm } from "../../lib/queries";

interface FieldDraft {
  key: string;
  id?: number;
  kind: FieldKind;
  label: string;
  help: string;
  required: boolean;
  staffOnly: boolean;
  options: string;
}

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

function toDrafts(form: BoardForm): FieldDraft[] {
  return form.fields.map((field) => ({
    key: `field-${field.id}`,
    id: field.id,
    kind: field.kind,
    label: field.label,
    help: field.help,
    required: field.required,
    staffOnly: field.staffOnly,
    options: field.options.join("\n"),
  }));
}

const optionList = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const count = (text: string, max: number) => {
  const value = Math.floor(Number(text));
  return Number.isFinite(value) && value > 0 ? Math.min(value, max) : 0;
};

export function BoardFormSettings() {
  const { data: boards = [], isLoading } = useBoards();
  const [picked, setPicked] = useState<string | null>(null);
  const slug = picked ?? boards[0]?.slug;

  if (isLoading) return null;
  if (!slug) return <p className="text-[12px] text-faint">Add a board first.</p>;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <SectionHead title="Post forms">
          Choose what people fill in when they post on each board: extra fields, a starting
          template, a form layout, and length limits. Boards you leave alone keep the plain title
          and description.
        </SectionHead>
        {boards.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-muted">Board</span>
            <Select
              label="Board"
              value={slug}
              onChange={setPicked}
              options={boards.map((board) => ({ value: board.slug, label: board.name }))}
            />
          </div>
        )}
      </section>
      <BoardFormLoader key={slug} slug={slug} />
    </div>
  );
}

function BoardFormLoader({ slug }: { slug: string }) {
  const { data: form, error } = useBoardForm(slug);
  if (!form)
    return error ? <ErrorText error={error} /> : <p className="text-[12px] text-muted">Loading…</p>;
  return <BoardFormEditor form={form} />;
}

function BoardFormEditor({ form }: { form: BoardForm }) {
  const save = useSaveBoardForm(form.board);
  const toast = useToast();
  const [fields, setFields] = useState<FieldDraft[]>(() => toDrafts(form));
  const [template, setTemplate] = useState(form.template);
  const [formMode, setFormMode] = useState(form.form);
  const [titlePattern, setTitlePattern] = useState(form.titlePattern);
  const [limits, setLimits] = useState({
    titleMin: form.requirements.titleMin ? String(form.requirements.titleMin) : "",
    titleMax: form.requirements.titleMax ? String(form.requirements.titleMax) : "",
    bodyMin: form.requirements.bodyMin ? String(form.requirements.bodyMin) : "",
    bodyMax: form.requirements.bodyMax ? String(form.requirements.bodyMax) : "",
  });
  const [bodyRequired, setBodyRequired] = useState(form.requirements.bodyRequired);

  const preview = fields.map((field, index) => ({
    id: field.id ?? -1 - index,
    kind: field.kind,
    label: field.label.trim(),
    help: "",
    required: false,
    staffOnly: field.staffOnly,
    options: [],
  }));
  const tokens = patternTokens(`${titlePattern}\n${formMode ? template : ""}`, preview);
  const hiddenTokens = tokens.filter((field) => field.staffOnly);

  function patch(key: string, change: Partial<FieldDraft>) {
    setFields((current) =>
      current.map((field) => (field.key === key ? { ...field, ...change } : field)),
    );
  }

  function move(index: number, by: number) {
    setFields((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item) next.splice(index + by, 0, item);
      return next;
    });
  }

  function addField() {
    setFields((current) => [
      ...current,
      {
        key: newKey(),
        kind: "short_text",
        label: "",
        help: "",
        required: false,
        staffOnly: false,
        options: "",
      },
    ]);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        template,
        form: formMode,
        titlePattern,
        requirements: {
          titleMin: count(limits.titleMin, LIMITS.title),
          titleMax: count(limits.titleMax, LIMITS.title),
          bodyMin: count(limits.bodyMin, LIMITS.body),
          bodyMax: count(limits.bodyMax, LIMITS.body),
          bodyRequired,
        },
        fields: fields.map((field) => ({
          id: field.id,
          kind: field.kind,
          label: field.label,
          help: field.help,
          required: field.required,
          staffOnly: field.staffOnly,
          options: field.kind === "select" ? optionList(field.options) : [],
        })),
      },
      {
        onSuccess: (saved) => {
          setFields(toDrafts(saved));
          toast({ message: "Post form saved." });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <SectionHead title="Fields">
          Extra questions on new posts, like a version number or where a problem happens. Answers
          show in a block on the post and in the API. Answers to staff-only fields are seen by staff
          and by the signed-in person who posted, and are left out of form titles and text.
        </SectionHead>
        {fields.length === 0 && <p className="text-[12px] text-faint">No fields yet.</p>}
        <ol className="flex flex-col gap-3">
          {fields.map((field, index) => (
            <li key={field.key} className="card flex flex-col gap-2.5 p-3.5">
              <div className="flex items-center gap-2">
                <input
                  className="input min-w-0 flex-1"
                  placeholder="Question, for example “Which version?”"
                  aria-label="Field label"
                  value={field.label}
                  maxLength={FIELD_LIMITS.label}
                  onChange={(e) => patch(field.key, { label: e.target.value })}
                  required
                />
                <div className="w-40 shrink-0">
                  <Select
                    label="Field type"
                    value={field.kind}
                    onChange={(kind) => patch(field.key, { kind })}
                    options={FIELD_KINDS.map((kind) => ({
                      value: kind,
                      label: FIELD_KIND_LABELS[kind],
                    }))}
                  />
                </div>
              </div>
              <input
                className="input"
                placeholder="Help text (optional)"
                aria-label="Help text"
                value={field.help}
                maxLength={FIELD_LIMITS.help}
                onChange={(e) => patch(field.key, { help: e.target.value })}
              />
              {field.kind === "select" && (
                <AutoTextarea
                  className="input h-auto min-h-16 rounded-2xl py-2.5 leading-5"
                  placeholder={"Options, one per line"}
                  aria-label="Options"
                  value={field.options}
                  onChange={(e) => patch(field.key, { options: e.target.value })}
                />
              )}
              <div className="flex items-center gap-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Checkbox
                    checked={field.required}
                    onChange={(required) => patch(field.key, { required })}
                  >
                    Required
                  </Checkbox>
                  <Checkbox
                    checked={field.staffOnly}
                    onChange={(staffOnly) => patch(field.key, { staffOnly })}
                  >
                    Only staff can see answers
                  </Checkbox>
                </div>
                <div className="flex-1" />
                <button
                  type="button"
                  className="inline-flex size-7 rotate-180 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg disabled:opacity-30"
                  aria-label={`Move ${field.label || "field"} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ChevronDown width={13} height={13} />
                </button>
                <button
                  type="button"
                  className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg disabled:opacity-30"
                  aria-label={`Move ${field.label || "field"} down`}
                  disabled={index === fields.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ChevronDown width={13} height={13} />
                </button>
                <button
                  type="button"
                  className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-rose-500"
                  aria-label={`Remove ${field.label || "field"}`}
                  onClick={() => {
                    if (
                      !field.id ||
                      confirm(`Remove “${field.label}”? Answers already given are removed too.`)
                    ) {
                      setFields((current) => current.filter((item) => item.key !== field.key));
                    }
                  }}
                >
                  <Trash width={13} height={13} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        {fields.length < FIELD_LIMITS.count && (
          <button type="button" className="btn-quiet h-8 w-fit px-3" onClick={addField}>
            <Plus width={12} height={12} /> Add field
          </button>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Template">
          The text a new post starts with. People can change it. Markdown works: ### for a heading,
          - for a list, **bold** for bold.
        </SectionHead>
        <AutoTextarea
          className="input h-auto min-h-24 rounded-2xl py-2.5 font-mono text-[12.5px] leading-5"
          placeholder={"### Steps to reproduce\n1. \n\n### What did you expect?"}
          aria-label="Template"
          value={template}
          maxLength={FIELD_LIMITS.template}
          onChange={(e) => setTemplate(e.target.value)}
        />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Form">
          Show the fields as a list of questions instead of a description box. Use {"{Field name}"}{" "}
          to put an answer into the title or template.
        </SectionHead>
        <Checkbox checked={formMode} onChange={setFormMode}>
          Show this board as a form
        </Checkbox>
        {formMode && (
          <div className="flex flex-col gap-3 pl-7">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-muted">
                Title, built from answers. Leave empty to ask for a title.
              </span>
              <input
                className="input"
                placeholder="{Area} bug in {Version}"
                value={titlePattern}
                maxLength={FIELD_LIMITS.titlePattern}
                onChange={(e) => setTitlePattern(e.target.value)}
              />
            </label>
            <p className="text-[12px] text-muted">
              The template above becomes the post text, with answers filled in. Leave it empty to
              show only the answers.
            </p>
            {tokens.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                Filled in from
                {tokens
                  .filter((field) => !field.staffOnly)
                  .map((field) => (
                    <span key={field.id} className="chip">
                      {field.label}
                    </span>
                  ))}
              </p>
            )}
            {hiddenTokens.length > 0 && (
              <p className="text-[12px] text-faint">
                {hiddenTokens.map((field) => field.label).join(", ")}{" "}
                {hiddenTokens.length === 1 ? "is" : "are"} staff-only, so{" "}
                {hiddenTokens.length === 1 ? "it stays" : "they stay"} empty in the title and text.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Requirements">
          Checked before a post is sent. Leave a length box empty for no limit. Mark fields as
          required above, and add posting rules under Rules. Team members and API keys skip these.
        </SectionHead>
        <Checkbox checked={bodyRequired} onChange={setBodyRequired}>
          Require a description
        </Checkbox>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ["titleMin", "Title at least", LIMITS.title],
              ["titleMax", "Title at most", LIMITS.title],
              ["bodyMin", "Description at least", LIMITS.body],
              ["bodyMax", "Description at most", LIMITS.body],
            ] as const
          ).map(([key, label, max]) => (
            <label key={key} className="flex flex-col gap-1.5">
              <span className="text-[12px] text-muted">{label}</span>
              <input
                className="input"
                type="number"
                min={0}
                max={max}
                placeholder="No limit"
                value={limits[key]}
                onChange={(e) => setLimits((current) => ({ ...current, [key]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        {formMode && (
          <p className="text-[12px] text-faint">
            Forms have no description box, so the description settings do not apply.
          </p>
        )}
      </section>

      <div className="flex items-center gap-3 border-t pt-4">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary h-8 px-3" disabled={save.isPending}>
          Save changes
        </button>
      </div>
    </form>
  );
}
