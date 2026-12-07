import {
  CUSTOM_ICON_LIMITS,
  type IconChoice,
  WORKFLOW_ICON_GROUPS,
  WORKFLOW_ICON_LABELS,
} from "@usercue/shared";
import { type FormEvent, useRef, useState } from "react";
import { CustomIconChoices } from "../../components/CustomIcons";
import { Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText } from "../../components/ui";
import { WorkflowGlyph } from "../../components/WorkflowIcon";
import { uploadImage } from "../../lib/api";
import {
  useAddCustomIcon,
  useCustomIcons,
  useDeleteCustomIcon,
  useSetBoardIcon,
} from "../../lib/customize";
import { can, useBoards, useMe } from "../../lib/queries";

const RASTER = "image/png,image/jpeg,image/gif";

function IconLibrary() {
  const { data: icons = [] } = useCustomIcons();
  const add = useAddCustomIcon();
  const remove = useDeleteCustomIcon();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const url = await uploadImage(file);
      await add.mutateAsync({ name: name.trim(), url });
      setName("");
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error("Upload failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="Icon library">
        Upload small images to use as icons for statuses, boards, and roles. PNG, JPEG, or GIF up to{" "}
        {CUSTOM_ICON_LIMITS.bytes / 1000} KB. Square images look best.
      </SectionHead>
      {icons.length > 0 && (
        <ul className="flex flex-col gap-1">
          {icons.map((icon) => (
            <li key={icon.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-hover/60">
                <img src={icon.url} alt="" className="size-[18px] rounded-[3px] object-contain" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px]">{icon.name}</span>
              <button
                type="button"
                aria-label={`Delete ${icon.name}`}
                className="inline-flex size-7 items-center justify-center rounded-full text-faint hover:bg-rose-500/10 hover:text-rose-600"
                disabled={remove.isPending}
                onClick={() => {
                  if (
                    confirm(
                      `Delete the ${icon.name} icon? Anything using it goes back to its default icon.`,
                    )
                  )
                    remove.mutate(icon.id);
                }}
              >
                <Trash width={13} height={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <input
          className="input h-8 max-w-[14rem] flex-1"
          placeholder="Icon name"
          aria-label="Icon name"
          value={name}
          maxLength={CUSTOM_ICON_LIMITS.name}
          required
          onChange={(e) => setName(e.target.value)}
        />
        <input
          ref={input}
          type="file"
          accept={RASTER}
          aria-label="Icon image"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="btn-quiet h-8 max-w-[12rem] truncate px-3"
          onClick={() => input.current?.click()}
        >
          {file ? file.name : "Choose image"}
        </button>
        <button
          type="submit"
          className="btn-primary"
          disabled={busy || add.isPending || !file || !name.trim()}
        >
          {busy ? "Uploading…" : "Add icon"}
        </button>
      </form>
      <ErrorText error={error ?? remove.error} />
    </section>
  );
}

function BoardIconRow({ board }: { board: { slug: string; name: string; icon: string } }) {
  const save = useSetBoardIcon();
  const [open, setOpen] = useState(false);
  const pick = (icon: string) => save.mutate({ slug: board.slug, icon });

  return (
    <li className="flex flex-col gap-3 border-b pb-3 last:border-0">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-hover/60">
          {board.icon ? (
            <WorkflowGlyph icon={board.icon as IconChoice} color="currentColor" size={18} />
          ) : (
            <span className="text-[11px] text-faint">None</span>
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">{board.name}</span>
        <button type="button" className="btn-quiet h-7 px-2.5" onClick={() => setOpen(!open)}>
          {open ? "Close" : "Change icon"}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 pl-11">
          {WORKFLOW_ICON_GROUPS.filter((group) => group.label !== "Original").map((group) => (
            <div key={group.label} className="flex flex-col gap-2">
              <span className="text-[10px] font-medium text-faint">{group.label}</span>
              <div className="flex flex-wrap gap-1.5">
                {group.icons.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-label={WORKFLOW_ICON_LABELS[item]}
                    aria-pressed={board.icon === item}
                    title={WORKFLOW_ICON_LABELS[item]}
                    disabled={save.isPending}
                    onClick={() => pick(item)}
                    className={`inline-flex size-9 items-center justify-center rounded-xl border transition-colors ${board.icon === item ? "border-accent-text/50 bg-accent-soft" : "border-transparent bg-hover/60 hover:bg-hover"}`}
                  >
                    <WorkflowGlyph icon={item} color="currentColor" size={18} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          <CustomIconChoices selected={board.icon} onPick={pick} />
          {board.icon && (
            <button
              type="button"
              className="btn-quiet h-7 w-fit px-2.5"
              disabled={save.isPending}
              onClick={() => pick("")}
            >
              Remove icon
            </button>
          )}
          <ErrorText error={save.error} />
        </div>
      )}
    </li>
  );
}

function BoardIcons() {
  const { data: boards = [] } = useBoards();
  if (boards.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Board icons">
        Shown next to each board name in the board tabs and the workspace sidebar.
      </SectionHead>
      <ul className="flex flex-col gap-3">
        {boards.map((board) => (
          <BoardIconRow key={board.slug} board={board} />
        ))}
      </ul>
    </section>
  );
}

export function IconSettings() {
  const { data: me } = useMe();
  return (
    <div className="flex flex-col gap-10">
      <IconLibrary />
      {can(me, "manage_boards") && <BoardIcons />}
    </div>
  );
}
