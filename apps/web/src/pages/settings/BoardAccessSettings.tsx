import { BOARD_VISIBILITIES, BOARD_VISIBILITY_LABELS, type BoardVisibility } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Lock } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { ErrorText } from "../../components/ui";
import { RoleChecklist } from "../../components/Visibility";
import type { Board } from "../../lib/api";
import { boardAccessChange, confirmChange } from "../../lib/confirmChange";
import { useBoards } from "../../lib/queries";
import { useRoleChoices, useSaveBoardVisibility } from "../../lib/visibilityQueries";

const HINTS: Record<BoardVisibility, string> = {
  public: "Anyone can read the board, including guests.",
  members: "Only people who are signed in can see the board and its posts.",
  roles: "Only people with one of the roles below can see the board and its posts.",
};

export function BoardAccessSettings() {
  const { data: boards, isLoading, error } = useBoards();
  if (isLoading) return null;
  if (!boards) return <ErrorText error={error} />;
  if (!boards.length) return <p className="text-[12px] text-faint">Add a board first.</p>;
  return (
    <div className="flex flex-col gap-8">
      <SectionHead title="Board access">
        Choose who can see each board. Staff with dashboard access always see every board. Hidden
        boards and their posts stay out of lists, search, the roadmap, the changelog, profiles and
        notifications for everyone else.
      </SectionHead>
      {boards.map((board) => (
        <BoardAccess key={board.slug} board={board} />
      ))}
    </div>
  );
}

function BoardAccess({ board }: { board: Board }) {
  const save = useSaveBoardVisibility();
  const { data: roles = [] } = useRoleChoices();
  const [visibility, setVisibility] = useState<BoardVisibility>(board.visibility);
  const [roleIds, setRoleIds] = useState<number[]>(board.roleIds);
  const [saved, setSaved] = useState(false);
  const savedKey = `${board.visibility}:${board.roleIds.join(",")}`;

  useEffect(() => {
    setVisibility(board.visibility);
    setRoleIds(board.roleIds);
  }, [savedKey]);

  const changed =
    visibility !== board.visibility ||
    (visibility === "roles" &&
      roleIds.slice().sort().join(",") !== board.roleIds.slice().sort().join(","));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = { visibility, roleIds: visibility === "roles" ? roleIds : [] };
    const roleName = (id: number) => roles.find((role) => role.id === id)?.name ?? "Unknown";
    if (!(await confirmChange(boardAccessChange(board.name, board, next, roleName)))) return;
    save.mutate(
      { slug: board.slug, ...next },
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
      <h2 className="flex items-center gap-1.5 text-[13px] font-medium">
        {board.visibility !== "public" && <Lock width={13} height={13} className="text-faint" />}
        {board.name}
      </h2>
      <div className="w-64">
        <Select
          label={`Who can see ${board.name}`}
          value={visibility}
          options={BOARD_VISIBILITIES.map((value) => ({
            value,
            label: BOARD_VISIBILITY_LABELS[value],
          }))}
          onChange={setVisibility}
        />
      </div>
      <p className="text-[12px] text-muted">{HINTS[visibility]}</p>
      {visibility === "roles" && <RoleChecklist selected={roleIds} onChange={setRoleIds} />}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || !changed || (visibility === "roles" && !roleIds.length)}
        >
          Save access
        </button>
        {saved && <span className="text-[12px] text-muted">Saved</span>}
        <ErrorText error={save.error} />
      </div>
    </form>
  );
}
