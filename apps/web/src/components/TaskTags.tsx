import { tagColorHex } from "@usercue/shared";
import { useTags } from "../lib/queries";
import { Close, Plus } from "./icons";
import { Select } from "./Select";

const TAG_LIMIT = 8;

const dot = (color: string) => (
  <span className="size-2 shrink-0 rounded-full" style={{ background: tagColorHex(color) }} />
);

export function TaskTags({
  value,
  onChange,
}: {
  value: number[];
  onChange: (tagIds: number[]) => void;
}) {
  const { data: tags = [] } = useTags();
  const selected = tags.filter((tag) => value.includes(tag.id));
  const addable = tags.filter((tag) => !value.includes(tag.id));
  const options = [
    {
      value: "",
      label: "Add tag",
      icon: <Plus width={14} height={14} className="shrink-0 text-faint" />,
    },
    ...addable.map((tag) => ({ value: String(tag.id), label: tag.name, icon: dot(tag.color) })),
  ];

  if (tags.length === 0) {
    return <p className="px-2 text-[12px] text-faint">No tags yet. Add them in Settings, Tags.</p>;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {selected.map((tag) => (
        <button
          key={tag.id}
          type="button"
          aria-label={`Remove ${tag.name}`}
          title={`Remove ${tag.name}`}
          className="chip max-w-full min-w-0 transition-colors hover:text-fg"
          onClick={() => onChange(value.filter((id) => id !== tag.id))}
        >
          {dot(tag.color)}
          <span className="min-w-0 truncate">{tag.name}</span>
          <Close width={10} height={10} className="shrink-0 text-faint" />
        </button>
      ))}
      {addable.length > 0 && selected.length < TAG_LIMIT && (
        <div className="w-28">
          <Select
            quiet
            label="Add tag"
            value=""
            options={options}
            onChange={(id) => {
              if (id) onChange([...value, Number(id)]);
            }}
          />
        </div>
      )}
    </div>
  );
}
