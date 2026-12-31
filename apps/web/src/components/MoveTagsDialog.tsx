import { useEffect, useRef, useState } from "react";
import { applyTagChoices, type BoardTag, type TagChoice, tagFits } from "../lib/tagBoards";
import { Select } from "./Select";
import { TagChip } from "./ui";

export function MoveTagsDialog({
  stray,
  tags,
  board,
  action,
  onConfirm,
  onClose,
}: {
  stray: BoardTag[];
  tags: BoardTag[];
  board: { id: number; name: string };
  action: string;
  onConfirm: (change: (tagIds: number[]) => number[]) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choices, setChoices] = useState<Map<number, TagChoice>>(new Map());
  const replacements = tags.filter((tag) => tagFits(tag, board.id));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="move-tags-title"
      className="card m-auto w-[min(28rem,calc(100%-1.5rem))] p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        <div>
          <p id="move-tags-title" className="text-[13px] font-medium">
            {stray.length === 1 ? "This tag isn't" : "These tags aren't"} used on {board.name}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            Keep it anyway, swap it for one of that board's tags, or take it off.
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {stray.map((tag) => (
            <li key={tag.id} className="flex items-center justify-between gap-3">
              <TagChip name={tag.name} color={tag.color} />
              <div className="w-44">
                <Select
                  label={`What to do with ${tag.name}`}
                  value={String(choices.get(tag.id) ?? "keep")}
                  options={[
                    { value: "keep", label: "Keep" },
                    { value: "remove", label: "Remove" },
                    ...replacements.map((item) => ({
                      value: String(item.id),
                      label: `Replace with ${item.name}`,
                    })),
                  ]}
                  onChange={(value) =>
                    setChoices((current) =>
                      new Map(current).set(
                        tag.id,
                        value === "keep" || value === "remove" ? value : Number(value),
                      ),
                    )
                  }
                />
              </div>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary h-8 px-4"
            onClick={() => onConfirm((tagIds) => applyTagChoices(tagIds, choices))}
          >
            {action}
          </button>
        </div>
      </div>
    </dialog>
  );
}
