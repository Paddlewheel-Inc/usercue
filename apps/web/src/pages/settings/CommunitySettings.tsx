import { GUIDELINES_LIMIT } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Select } from "../../components/Select";
import { ErrorText } from "../../components/ui";
import { useSaveGuidelines } from "../../lib/communityQueries";
import { can, useBoards, useMe } from "../../lib/queries";

export function CommunitySettings() {
  const { data: me } = useMe();
  return (
    <div className="flex flex-col gap-10">{can(me, "manage_boards") && <GuidelinesSection />}</div>
  );
}

function GuidelinesSection() {
  const { data: boards = [] } = useBoards();
  const save = useSaveGuidelines();
  const [slug, setSlug] = useState("");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const board = boards.find((item) => item.slug === slug) ?? boards[0];

  useEffect(() => {
    if (board) {
      setSlug(board.slug);
      setText(board.guidelines);
    }
  }, [board?.slug, board?.guidelines]);

  if (!board) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!board) return;
    save.mutate(
      { slug: board.slug, guidelines: text },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Posting guidelines</h2>
        <p className="mt-1 text-[12px] text-muted">
          Shown above the new suggestion form on the board. Markdown works, like **bold**, lists and
          [links](https://example.com). Leave it empty to hide it.
        </p>
      </div>
      {boards.length > 1 && (
        <div className="w-56">
          <Select
            label="Board"
            value={board.slug}
            options={boards.map((item) => ({ value: item.slug, label: item.name }))}
            onChange={setSlug}
          />
        </div>
      )}
      <textarea
        className="input h-auto min-h-32 resize-y rounded-2xl py-2.5 font-mono text-[12px] leading-5"
        aria-label={`Posting guidelines for ${board.name}`}
        placeholder="For example: search before you post, and keep one idea per suggestion."
        value={text}
        maxLength={GUIDELINES_LIMIT}
        rows={6}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || text === board.guidelines}
        >
          Save guidelines
        </button>
        {saved && <span className="text-[12px] text-muted">Saved</span>}
        <ErrorText error={save.error} />
      </div>
    </form>
  );
}
