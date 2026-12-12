import { PRIORITY_LEVELS, type PriorityLevel } from "@usercue/shared";
import { useState } from "react";
import type { PostDetail } from "../lib/api";
import { timeAgo } from "../lib/format";
import {
  can,
  useAddNote,
  useAiSummary,
  useAiTags,
  useDeleteNote,
  useMe,
  usePostTriage,
  useTags,
  useUpdatePost,
} from "../lib/queries";
import { PropertyRow, SectionTitle } from "./details";
import { Select } from "./Select";
import { ErrorText } from "./ui";

const LEVEL_NAMES: Record<PriorityLevel, string> = {
  1: "Very low",
  2: "Low",
  3: "Medium",
  4: "High",
  5: "Very high",
};
const LEVEL_OPTIONS = [
  { value: "", label: "Not set" },
  ...PRIORITY_LEVELS.map((level) => ({ value: String(level), label: LEVEL_NAMES[level] })),
];

const parseLevel = (value: string): PriorityLevel | null =>
  PRIORITY_LEVELS.find((level) => String(level) === value) ?? null;

export function useTriageAccess(post: PostDetail) {
  const { data: me } = useMe();
  return {
    scoring: me?.triageBoards.includes(post.board) ?? false,
    assist: me?.aiEnabled ?? false,
  };
}

export function ScoreRows({ post }: { post: PostDetail }) {
  const { data: triage } = usePostTriage(post.id, true);
  const update = useUpdatePost(post.id);
  if (!triage) return null;

  return (
    <>
      <PropertyRow label="Impact">
        <Select
          quiet
          label="Impact"
          value={triage.impact === null ? "" : String(triage.impact)}
          options={LEVEL_OPTIONS}
          onChange={(value) => update.mutate({ impact: parseLevel(value) })}
        />
      </PropertyRow>
      <PropertyRow label="Effort">
        <Select
          quiet
          label="Effort"
          value={triage.effort === null ? "" : String(triage.effort)}
          options={LEVEL_OPTIONS}
          onChange={(value) => update.mutate({ effort: parseLevel(value) })}
        />
      </PropertyRow>
      <PropertyRow label="Score">
        {triage.score === null ? (
          <span className="px-3 text-[13px] text-faint">None</span>
        ) : (
          <span className="px-3 text-[13px] font-semibold tabular-nums">{triage.score}</span>
        )}
      </PropertyRow>
      <ErrorText error={update.error} />
    </>
  );
}

export function TeamNotes({ post }: { post: PostDetail }) {
  const { scoring, assist } = useTriageAccess(post);
  const { data: triage } = usePostTriage(post.id, scoring);
  const [open, setOpen] = useState(false);
  if (!scoring && !assist) return null;

  return (
    <section className="flex flex-col gap-4">
      <SectionTitle
        title="Team notes"
        count={triage?.notes.length || undefined}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        <span className="text-[12px] text-faint">Only your team can see this</span>
      </SectionTitle>
      {open && scoring && <Notes postId={post.id} />}
      {open && assist && <AiAssist post={post} />}
    </section>
  );
}

function AiAssist({ post }: { post: PostDetail }) {
  const { data: me } = useMe();
  const canEdit = can(me, "manage_posts");
  const summary = useAiSummary();
  const suggest = useAiTags();
  const update = useUpdatePost(post.id);
  const { data: tags = [] } = useTags(true);
  const suggested = suggest.data?.tagIds ?? [];
  const names = tags.filter((tag) => suggested.includes(tag.id));
  const current = post.tags.map((tag) => tag.id);
  const fresh = suggested.filter((id) => !current.includes(id));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-ghost h-7 px-2.5"
          disabled={summary.isPending}
          onClick={() => summary.mutate(post.id)}
        >
          {summary.isPending ? "Summarising…" : "Summarise thread"}
        </button>
        <button
          type="button"
          className="btn-ghost h-7 px-2.5"
          disabled={suggest.isPending}
          onClick={() => suggest.mutate(post.id)}
        >
          {suggest.isPending ? "Thinking…" : "Suggest tags"}
        </button>
      </div>
      {summary.data && (
        <p className="rounded-2xl bg-hover/60 px-4 py-3 text-[13px] leading-6 whitespace-pre-line">
          {summary.data.summary}
        </p>
      )}
      {suggest.data && (
        <div className="flex flex-wrap items-center gap-1.5">
          {names.length === 0 ? (
            <span className="px-1 text-[12px] text-muted">No matching tags.</span>
          ) : (
            names.map((tag) => (
              <span key={tag.id} className="chip">
                {tag.name}
              </span>
            ))
          )}
          {fresh.length > 0 && canEdit && (
            <button
              type="button"
              className="btn-primary h-7 px-2.5"
              disabled={update.isPending}
              onClick={() => update.mutate({ tagIds: [...current, ...fresh].slice(0, 8) })}
            >
              Apply
            </button>
          )}
        </div>
      )}
      <ErrorText error={summary.error ?? suggest.error ?? update.error} />
    </div>
  );
}

function Notes({ postId }: { postId: number }) {
  const { data: triage } = usePostTriage(postId, true);
  const add = useAddNote(postId);
  const remove = useDeleteNote(postId);
  const [body, setBody] = useState("");
  const notes = triage?.notes ?? [];

  return (
    <div className="flex flex-col gap-3">
      {notes.length > 0 && (
        <ul className="-mx-3 flex flex-col">
          {notes.map((note) => (
            <li
              key={note.id}
              className="group rounded-xl px-3 py-2 transition-colors hover:bg-hover/50"
            >
              <p className="flex items-center gap-2 text-[12px]">
                <span className="font-medium">{note.authorName}</span>
                <span className="text-faint">{timeAgo(note.createdAt)}</span>
                <span className="flex-1" />
                {note.canDelete && (
                  <button
                    type="button"
                    className="text-faint pointer-fine:opacity-0 transition-[opacity,color] group-hover:opacity-100 hover:text-rose-500 focus-visible:opacity-100"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (confirm("Delete this note?")) remove.mutate(note.id);
                    }}
                  >
                    Delete
                  </button>
                )}
              </p>
              <p className="mt-0.5 text-[13px] leading-6 whitespace-pre-wrap">{note.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(body, { onSuccess: () => setBody("") });
        }}
      >
        <textarea
          className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none rounded-2xl bg-hover/60 px-4 py-2.5 text-[13px] leading-5 outline-none transition-colors placeholder:text-faint focus:bg-hover"
          rows={1}
          aria-label="Add a note for the team"
          placeholder="Add a note for the team…"
          value={body}
          maxLength={2000}
          onChange={(e) => setBody(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={add.isPending || !body.trim()}>
          Add
        </button>
      </form>
      <ErrorText error={add.error ?? remove.error} />
    </div>
  );
}
