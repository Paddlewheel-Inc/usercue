import { useState } from "react";

export interface FieldEdit {
  text: string;
  saved: string;
  start: string | null;
}

export const newFieldEdit = (saved: string): FieldEdit => ({ text: saved, saved, start: null });

export function syncFieldEdit(draft: FieldEdit, saved: string): FieldEdit {
  if (saved === draft.saved) return draft;
  return { ...draft, saved, text: draft.start === null ? saved : draft.text };
}

export const focusFieldEdit = (draft: FieldEdit): FieldEdit => ({
  ...draft,
  start: draft.start ?? draft.text,
});

export function blurFieldEdit(
  draft: FieldEdit,
  required = false,
): { draft: FieldEdit; save: string | null } {
  const text = draft.text.trim();
  const edited = draft.start !== null && text !== draft.start.trim();
  if (!edited || (required && !text)) return { draft: newFieldEdit(draft.saved), save: null };
  return {
    draft: { text, saved: draft.saved, start: null },
    save: text === draft.saved ? null : text,
  };
}

export function useFieldEdit(saved: string, required = false) {
  const [draft, setDraft] = useState(() => newFieldEdit(saved));
  const current = syncFieldEdit(draft, saved);
  if (current !== draft) setDraft(current);
  return {
    text: current.text,
    change: (text: string) => setDraft((value) => ({ ...value, text })),
    focus: () => setDraft(focusFieldEdit),
    blur: () => {
      const result = blurFieldEdit(current, required);
      setDraft(result.draft);
      return result.save;
    },
  };
}
