import { forwardRef, useState } from "react";
import { type TaskOptions, useTaskStaff } from "../lib/workQueries";
import { DatePicker } from "./DatePicker";
import { Plus } from "./icons";
import { Select } from "./Select";
import { TaskTags } from "./TaskTags";
import { ErrorText } from "./ui";
import { personOptions, TASK_PRIORITY_OPTIONS, TASK_STATUS_OPTIONS } from "./work";

export const QuickAdd = forwardRef<
  HTMLInputElement,
  {
    placeholder: string;
    pending: boolean;
    error: Error | null;
    autoFocus?: boolean;
    compact?: boolean;
    defaults?: TaskOptions;
    onSubmit: (title: string, options: TaskOptions, done: () => void) => void;
    onCancel?: () => void;
  }
>(function QuickAdd(
  { placeholder, pending, error, autoFocus = false, compact = false, defaults, onSubmit, onCancel },
  ref,
) {
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<TaskOptions>({});
  const options = { ...defaults, ...picked };
  const typing = title.trim().length > 0;

  function reset() {
    setTitle("");
    setPicked({});
  }

  function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const text = title.trim();
    if (!text || pending) return;
    onSubmit(text, options, reset);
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
            reset();
            if (onCancel) onCancel();
            else e.currentTarget.blur();
          }}
          onBlur={() => {
            if (onCancel && !title.trim()) onCancel();
          }}
        />
        {typing && <span className="shrink-0 text-[11px] text-faint">↵ to add</span>}
      </label>
      {typing && (
        <TaskOptionFields
          value={options}
          pending={pending}
          onChange={(patch) => setPicked((current) => ({ ...current, ...patch }))}
        />
      )}
      <ErrorText error={error} />
    </form>
  );
});

function TaskOptionFields({
  value,
  pending,
  onChange,
}: {
  value: TaskOptions;
  pending: boolean;
  onChange: (patch: TaskOptions) => void;
}) {
  const { data: staff = [] } = useTaskStaff();
  return (
    <div className="@container animate-rise rounded-xl bg-hover/60 p-1.5">
      <div className="grid grid-cols-2 gap-x-1 @lg:grid-cols-4">
        <Select
          quiet
          label="Status"
          value={value.status ?? "todo"}
          options={TASK_STATUS_OPTIONS}
          onChange={(status) => onChange({ status })}
        />
        <Select
          quiet
          label="Priority"
          value={value.priority ?? "none"}
          options={TASK_PRIORITY_OPTIONS}
          onChange={(priority) => onChange({ priority })}
        />
        <Select
          quiet
          label="Manager"
          value={String(value.managerId ?? 0)}
          options={personOptions(staff, "No manager")}
          onChange={(id) => onChange({ managerId: Number(id) || null })}
        />
        <DatePicker
          quiet
          label="Due date"
          placeholder="No due date"
          value={value.dueDate ?? ""}
          onChange={(dueDate) => onChange({ dueDate })}
        />
      </div>
      <div className="flex items-end justify-between gap-2 pt-1">
        <TaskTags value={value.tagIds ?? []} onChange={(tagIds) => onChange({ tagIds })} />
        <button type="submit" className="btn-primary h-7 shrink-0 px-3" disabled={pending}>
          Add
        </button>
      </div>
    </div>
  );
}
