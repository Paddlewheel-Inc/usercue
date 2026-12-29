import { useState } from "react";
import type { Post } from "../lib/api";
import { BULK_LIMIT, type BulkFailure, withoutTag, withTag } from "../lib/bulkPosts";
import { confirmChange } from "../lib/confirmChange";
import { can, useBoards, useMe, useTags, useUpdatePosts } from "../lib/queries";
import { strayTags } from "../lib/tagBoards";
import { useWorkflow } from "../lib/workflow";
import { useTaskStaff } from "../lib/workQueries";
import { MoveTagsDialog } from "./MoveTagsDialog";
import { Select } from "./Select";
import { ErrorText, useToast } from "./ui";

const suggestions = (count: number) => (count === 1 ? "1 suggestion" : `${count} suggestions`);

const tagsOn = (posts: Post[]) => [
  ...new Set(posts.flatMap((post) => post.tags.map((tag) => tag.id))),
];

export function BulkActions({
  picked,
  onPick,
}: {
  picked: Post[];
  onPick: (posts: Post[]) => void;
}) {
  const { data: me } = useMe();
  const canEdit = can(me, "manage_posts");
  const canStatus = can(me, "change_post_status");
  const assigns = canStatus && me?.assignmentMode !== "off";
  const { statuses } = useWorkflow();
  const { data: boards = [] } = useBoards();
  const { data: tags = [] } = useTags(canEdit);
  const { data: staff = [] } = useTaskStaff(assigns);
  const update = useUpdatePosts();
  const toast = useToast();
  const [done, setDone] = useState(0);
  const [failures, setFailures] = useState<BulkFailure<Post>[]>([]);
  const [movingTo, setMovingTo] = useState<(typeof boards)[number] | null>(null);
  const busy = update.isPending;
  const disabled = busy || picked.length === 0;
  const count = suggestions(picked.length);
  const pickedTags = tagsOn(picked);

  function run(posts: Post[], patchFor: Parameters<typeof update.mutate>[0]["patchFor"]) {
    setDone(0);
    setFailures([]);
    update.mutate(
      { posts, patchFor, onProgress: setDone },
      {
        onSuccess: (failed) => {
          setFailures(failed);
          onPick(failed.map((item) => item.post));
          if (failed.length < posts.length) {
            toast({ message: `Updated ${suggestions(posts.length - failed.length)}.` });
          }
        },
      },
    );
  }

  async function ask(
    title: string,
    body: string,
    patchFor: Parameters<typeof run>[1],
    posts = picked,
  ) {
    if (await confirmChange({ title, body, action: "Update" })) run(posts, patchFor);
  }

  function setStatus(id: string) {
    const status = statuses.find((item) => item.id === id);
    if (!status) return;
    ask(
      `Move ${count} to ${status.name}?`,
      "People who follow them are notified, unless that's turned off in Settings.",
      () => ({ status: id }),
    );
  }

  function setBoard(slug: string) {
    const board = boards.find((item) => item.slug === slug);
    if (!board) return;
    const moving = picked.filter((post) => post.board !== slug);
    if (moving.length === 0) {
      toast({ message: `They're already on ${board.name}.` });
      return;
    }
    if (strayTags(tagsOn(moving), tags, board.id).length) setMovingTo(board);
    else {
      ask(
        `Move ${suggestions(moving.length)} to ${board.name}?`,
        "Anyone who can't see that board will no longer see them.",
        () => ({ board: slug }),
        moving,
      );
    }
  }

  function setAssignee(value: string) {
    if (!value) return;
    const person = staff.find((item) => String(item.id) === value);
    ask(
      person ? `Assign ${count} to ${person.name}?` : `Unassign ${count}?`,
      "This replaces whoever is assigned now.",
      () => ({ assigneeId: person?.id ?? null }),
    );
  }

  function changeTag(value: string, add: boolean) {
    const tag = tags.find((item) => String(item.id) === value);
    if (!tag) return;
    ask(
      add ? `Add “${tag.name}” to ${count}?` : `Remove “${tag.name}” from ${count}?`,
      "Their other tags stay as they are.",
      (tagIds) => ({ tagIds: add ? withTag(tagIds, tag.id) : withoutTag(tagIds, tag.id) }),
    );
  }

  const moving = movingTo ? picked.filter((post) => post.board !== movingTo.slug) : [];
  const tagOptions = (items: typeof tags, label: string) => [
    { value: "", label },
    ...items.map((tag) => ({ value: String(tag.id), label: tag.name })),
  ];

  return (
    <div className="flex shrink-0 flex-col gap-2 px-4 pb-3">
      <p className="px-1 text-[12px] text-muted" aria-live="polite">
        {busy
          ? `Updating ${done} of ${update.variables?.posts.length ?? 0}…`
          : picked.length === 0
            ? `Choose up to ${BULK_LIMIT} suggestions.`
            : `${picked.length} selected`}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {canStatus && (
          <Select
            label="Change status"
            value=""
            disabled={disabled}
            options={[
              { value: "", label: "Status" },
              ...statuses.map((item) => ({ value: item.id, label: item.name })),
            ]}
            onChange={setStatus}
          />
        )}
        {assigns && (
          <Select
            label="Change assignee"
            value=""
            disabled={disabled}
            options={[
              { value: "", label: "Assignee" },
              { value: "0", label: "Unassigned" },
              ...staff.map((person) => ({ value: String(person.id), label: person.name })),
            ]}
            onChange={setAssignee}
          />
        )}
        {canEdit && boards.length > 1 && (
          <Select
            label="Move to board"
            value=""
            disabled={disabled}
            options={[
              { value: "", label: "Board" },
              ...boards.map((board) => ({ value: board.slug, label: board.name })),
            ]}
            onChange={setBoard}
          />
        )}
        {canEdit && tags.length > 0 && (
          <>
            <Select
              label="Add a tag"
              value=""
              disabled={disabled}
              options={tagOptions(tags, "Add tag")}
              onChange={(value) => changeTag(value, true)}
            />
            <Select
              label="Remove a tag"
              value=""
              disabled={disabled || pickedTags.length === 0}
              options={tagOptions(
                tags.filter((tag) => pickedTags.includes(tag.id)),
                "Remove tag",
              )}
              onChange={(value) => changeTag(value, false)}
            />
          </>
        )}
      </div>
      {failures.length > 0 && (
        <div className="max-h-32 overflow-y-auto px-1">
          <p className="text-[12px] font-medium">
            {suggestions(failures.length)} couldn't be updated and stayed selected.
          </p>
          {failures.map(({ post, message }) => (
            <ErrorText key={post.id} error={new Error(`${post.title}: ${message}`)} />
          ))}
        </div>
      )}
      {movingTo && (
        <MoveTagsDialog
          stray={strayTags(tagsOn(moving), tags, movingTo.id)}
          tags={tags}
          board={movingTo}
          action={`Move ${suggestions(moving.length)}`}
          onClose={() => setMovingTo(null)}
          onConfirm={(change) => {
            setMovingTo(null);
            run(moving, (tagIds) => ({ board: movingTo.slug, tagIds: change(tagIds) }));
          }}
        />
      )}
    </div>
  );
}
