import { findUrls, TEAM_BOARD_LIMITS } from "@usercue/shared";
import { type FormEvent, type ReactNode, useState } from "react";
import { dateTimeLabel, timeAgo } from "../lib/format";
import { useDeleteNote, usePostNote, useTeamBoard, useUpdateNote } from "../lib/teamBoard";
import { Pen, Pin, Trash } from "./icons";
import { Avatar, ErrorText } from "./ui";

function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const { start, end, url } of findUrls(text)) {
    parts.push(text.slice(last, start));
    parts.push(
      <a
        key={start}
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-accent-text underline-offset-2 hover:underline"
      >
        {text.slice(start, end)}
      </a>,
    );
    last = end;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function NoteForm({
  initial = "",
  label,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial?: string;
  label: string;
  pending: boolean;
  error?: Error | null;
  onSubmit: (body: string, reset: () => void) => void;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initial);
  function send() {
    if (pending || !body.trim()) return;
    onSubmit(body.trim(), () => setBody(""));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    send();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <textarea
        className="input h-auto min-h-16 resize-none rounded-2xl py-2.5 leading-5"
        rows={2}
        value={body}
        maxLength={TEAM_BOARD_LIMITS.body}
        placeholder="Leave a note for the team"
        aria-label="Note"
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            send();
          }
        }}
      />
      {error !== undefined && <ErrorText error={error} />}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className="btn-quiet h-7 px-3 text-[12px]" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary h-7 px-3.5 text-[12px]"
          disabled={pending || !body.trim()}
        >
          {label}
        </button>
      </div>
    </form>
  );
}

export function TeamBoard() {
  const { data } = useTeamBoard();
  const post = usePostNote();
  const update = useUpdateNote();
  const remove = useDeleteNote();
  const [editing, setEditing] = useState<number | null>(null);

  if (!data) return null;

  const clearErrors = () => {
    post.reset();
    update.reset();
    remove.reset();
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight">Team board</h2>
        <p className="mt-0.5 text-[12px] text-muted">
          Notes for the team. Only people with dashboard access can see them.
        </p>
      </div>
      <div className="card flex flex-col gap-1 p-3">
        <NoteForm
          label="Post note"
          pending={post.isPending}
          onSubmit={(body, reset) => {
            clearErrors();
            post.mutate(body, { onSuccess: reset });
          }}
        />
        <ErrorText error={post.error ?? remove.error ?? (editing === null ? update.error : null)} />
        {data.notes.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1">
            {data.notes.map((note) => (
              <li
                key={note.id}
                className={`group flex gap-3 rounded-2xl px-2.5 py-2.5 ${note.pinned ? "bg-accent-soft/50" : ""}`}
              >
                <Avatar name={note.authorName} src={note.authorAvatar} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-1.5 text-[12px]">
                    <span className="font-medium">{note.authorName}</span>
                    <time
                      className="text-faint"
                      dateTime={new Date(note.createdAt * 1000).toISOString()}
                      title={dateTimeLabel(note.createdAt)}
                    >
                      {timeAgo(note.createdAt)}
                      {note.editedAt ? " · edited" : ""}
                    </time>
                    {note.pinned && (
                      <span className="inline-flex items-center gap-0.5 text-accent-text">
                        <Pin width={11} height={11} />
                        Pinned
                      </span>
                    )}
                  </p>
                  {editing === note.id ? (
                    <div className="mt-1.5">
                      <NoteForm
                        initial={note.body}
                        label="Save"
                        pending={update.isPending}
                        error={update.error}
                        onCancel={() => setEditing(null)}
                        onSubmit={(body) => {
                          if (body === note.body) {
                            setEditing(null);
                            return;
                          }
                          update.mutate(
                            { id: note.id, body },
                            { onSuccess: () => setEditing(null) },
                          );
                        }}
                      />
                    </div>
                  ) : (
                    <p className="mt-0.5 whitespace-pre-line break-words text-[13px] leading-5">
                      <LinkedText text={note.body} />
                    </p>
                  )}
                </div>
                {editing !== note.id && (
                  <div className="flex shrink-0 items-start gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      aria-label={note.pinned ? "Unpin note" : "Pin note"}
                      title={note.pinned ? "Unpin" : "Pin"}
                      className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg"
                      disabled={update.isPending}
                      onClick={() => {
                        clearErrors();
                        update.mutate({ id: note.id, pinned: !note.pinned });
                      }}
                    >
                      <Pin width={12} height={12} />
                    </button>
                    {note.own && (
                      <button
                        type="button"
                        aria-label="Edit note"
                        title="Edit"
                        className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-fg"
                        onClick={() => {
                          clearErrors();
                          setEditing(note.id);
                        }}
                      >
                        <Pen width={12} height={12} />
                      </button>
                    )}
                    {(note.own || data.canModerate) && (
                      <button
                        type="button"
                        aria-label="Delete note"
                        title="Delete"
                        className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-rose-500/10 hover:text-rose-600"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (!confirm("Delete this note?")) return;
                          clearErrors();
                          remove.mutate(note.id);
                        }}
                      >
                        <Trash width={12} height={12} />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
