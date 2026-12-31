import { markdownToHtml, WORK_LIMITS } from "@usercue/shared";
import { useRef, useState } from "react";
import { useFieldEdit } from "../lib/fieldEdit";
import { AutoTextarea } from "./AutoTextarea";
import { Pencil } from "./icons";
import { MediaButton, useMediaUpload } from "./MediaUpload";
import { RichText } from "./RichText";
import { ErrorText } from "./ui";

export function TaskDescription({
  value,
  onSave,
}: {
  value: string;
  onSave: (description: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const field = useFieldEdit(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const media = useMediaUpload({
    input,
    maxLength: WORK_LIMITS.taskDescription,
    onInsert: (text) => {
      field.focus();
      field.change(text);
    },
  });

  if (!editing && field.text.trim()) {
    return (
      <div className="group relative pt-1 pr-8 text-[14px] leading-6 text-fg/90">
        <RichText html={markdownToHtml(field.text, { headings: true })} />
        <button
          type="button"
          aria-label="Edit description"
          title="Edit description"
          className="absolute top-1 right-0 inline-flex size-7 items-center justify-center rounded-full text-faint transition pointer-fine:opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100"
          onClick={() => setEditing(true)}
        >
          <Pencil width={13} height={13} />
        </button>
      </div>
    );
  }

  return (
    <div
      className="-mx-2.5 flex flex-col rounded-xl transition-colors hover:bg-hover/50 focus-within:bg-hover/70"
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        const next = field.blur();
        if (next !== null) onSave(next);
        if (!media.busy && !e.currentTarget.contains(document.activeElement)) setEditing(false);
      }}
    >
      <AutoTextarea
        inputRef={input}
        aria-label="Description"
        placeholder="Add a description…"
        value={field.text}
        maxLength={WORK_LIMITS.taskDescription}
        autoFocus={editing}
        className="min-h-12 w-full bg-transparent px-2.5 py-2 text-[14px] leading-6 text-fg/90 outline-none placeholder:text-faint"
        onChange={(e) => field.change(e.target.value)}
        onFocus={() => {
          field.focus();
          setEditing(true);
        }}
        {...media.handlers}
      />
      {editing && (
        <div className="flex items-center gap-2 px-1.5 pb-1.5">
          <MediaButton busy={media.busy} onPick={media.add} />
          <span className="text-[11px] text-faint">Markdown works here</span>
          <ErrorText error={media.error} />
        </div>
      )}
    </div>
  );
}
