import { type ClipboardEvent, type DragEvent, type RefObject, useRef, useState } from "react";
import { uploadFile } from "../lib/api";
import { insertMedia } from "../lib/mediaMarkdown";
import { isMedia } from "./Editor";
import { ImageIcon } from "./icons";

const MEDIA_TYPES = "image/jpeg,image/png,image/gif,video/mp4,video/webm,video/quicktime";

export function useMediaUpload({
  input,
  maxLength,
  onInsert,
}: {
  input: RefObject<HTMLTextAreaElement | null>;
  maxLength: number;
  onInsert: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function add(files: File[]) {
    if (busy || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        const url = await uploadFile(file);
        const field = input.current;
        if (!field) return;
        const next = insertMedia(field.value, field.selectionStart, file.name, url);
        if (next.text.length > maxLength) {
          throw new Error("There isn't room for that file. Shorten the text and try again.");
        }
        field.focus();
        onInsert(next.text);
        await new Promise(requestAnimationFrame);
        field.setSelectionRange(next.caret, next.caret);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error("Could not upload file"));
    } finally {
      setBusy(false);
    }
  }

  function take(event: { preventDefault: () => void }, data: DataTransfer) {
    const files = [...data.files].filter(isMedia);
    if (files.length === 0) return;
    event.preventDefault();
    void add(files);
  }

  return {
    busy,
    error,
    add,
    handlers: {
      onPaste: (event: ClipboardEvent) => take(event, event.clipboardData),
      onDragOver: (event: DragEvent) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      },
      onDrop: (event: DragEvent) => take(event, event.dataTransfer),
    },
  };
}

export function MediaButton({ busy, onPick }: { busy: boolean; onPick: (files: File[]) => void }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="Add an image or video"
        title="Add an image or video"
        disabled={busy}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-[12px] text-muted transition-colors hover:bg-fg/[0.06] hover:text-fg disabled:opacity-50"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => file.current?.click()}
      >
        <ImageIcon />
        {busy && "Uploading…"}
      </button>
      <input
        ref={file}
        type="file"
        accept={MEDIA_TYPES}
        multiple
        hidden
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}
