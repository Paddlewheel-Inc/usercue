import { forwardRef, useState } from "react";
import { Plus } from "./icons";
import { ErrorText } from "./ui";

export const QuickAdd = forwardRef<
  HTMLInputElement,
  {
    placeholder: string;
    pending: boolean;
    error: Error | null;
    autoFocus?: boolean;
    compact?: boolean;
    onSubmit: (title: string, done: () => void) => void;
    onCancel?: () => void;
  }
>(function QuickAdd(
  { placeholder, pending, error, autoFocus = false, compact = false, onSubmit, onCancel },
  ref,
) {
  const [title, setTitle] = useState("");

  function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const text = title.trim();
    if (!text || pending) return;
    onSubmit(text, () => setTitle(""));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <label
        className={`flex items-center gap-2 rounded-xl text-faint transition-colors focus-within:bg-hover focus-within:text-fg hover:bg-hover/60 ${
          compact ? "h-9 bg-raised px-2.5" : "h-10 px-3"
        }`}
      >
        <Plus className="shrink-0" />
        <input
          ref={ref}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint"
          placeholder={placeholder}
          aria-label={placeholder}
          value={title}
          maxLength={140}
          autoFocus={autoFocus}
          aria-busy={pending}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) return submit(e);
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setTitle("");
            if (onCancel) onCancel();
            else e.currentTarget.blur();
          }}
          onBlur={() => {
            if (onCancel && !title.trim()) onCancel();
          }}
        />
        {title.trim() && <span className="shrink-0 text-[11px] text-faint">↵ to add</span>}
      </label>
      <ErrorText error={error} />
    </form>
  );
});
