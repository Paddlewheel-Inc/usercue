import { useState } from "react";
import type { Post } from "../lib/api";
import {
  useBoards,
  useMergeHistory,
  useMergePost,
  usePost,
  usePosts,
  useTags,
} from "../lib/queries";
import { strayTags } from "../lib/tagBoards";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { MoveTagsDialog } from "./MoveTagsDialog";
import { Checkbox, ErrorText } from "./ui";
import { StatusIcon } from "./WorkflowIcon";

export function MergePanel({
  postId,
  onClose,
  onMerged,
}: {
  postId: number;
  onClose: () => void;
  onMerged: (targetId: number) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 250);
  const { data: posts = [] } = usePosts({ q: q || undefined, sort: "top" });
  const merge = useMergePost(postId);
  const history = useMergeHistory(postId);
  const [target, setTarget] = useState<{ id: number; title: string } | null>(null);
  const [approved, setApproved] = useState<string[]>([]);
  const { data: source } = usePost(postId);
  const { data: boards = [] } = useBoards();
  const { data: tags = [] } = useTags();
  const sourceTags = source?.tags.map((tag) => tag.id) ?? [];
  const [keptTags, setKeptTags] = useState<number[]>();
  const [choosing, setChoosing] = useState<Post | null>(null);
  const boardOf = (post: Post) => boards.find((board) => board.slug === post.board);
  const strayFor = (post: Post) => {
    const board = boardOf(post);
    const onTarget = post.tags.map((tag) => tag.id);
    return board
      ? strayTags(sourceTags, tags, board.id).filter((tag) => !onTarget.includes(tag.id))
      : [];
  };
  const choosingBoard = choosing ? boardOf(choosing) : undefined;

  function submit(post: { id: number; title: string }, ids: string[] = [], tagIds?: number[]) {
    setTarget(post);
    setKeptTags(tagIds);
    merge.mutate(
      { targetId: post.id, approved: ids, tagIds },
      {
        onSuccess: (result) => {
          if ("targetId" in result) onMerged(result.targetId);
          else setApproved([]);
        },
      },
    );
  }
  const review = merge.data && "conflicts" in merge.data ? merge.data.conflicts : null;
  const candidates = posts.filter((post) => post.id !== postId).slice(0, 8);

  return (
    <div className="card flex animate-rise flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[13px] font-medium">Merge into another post</p>
        <button type="button" className="btn-quiet h-7 px-2.5" onClick={onClose}>
          Cancel
        </button>
      </div>
      {history.data && history.data.length > 0 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-medium">Merge history</summary>
          {history.data.map((item, index) => (
            <div key={index} className="mt-2 wrap-anywhere">
              <strong>
                Post #{item.source_id} · {item.label}
              </strong>
              <p>Original: {item.original}</p>
              <p>Kept: {item.kept}</p>
            </div>
          ))}
        </details>
      )}
      <ErrorText error={history.error} />
      {target && review ? (
        <>
          <p className="text-[13px]">
            Review the differences before merging into <strong>{target.title}</strong>. The
            destination stays active. Save each difference in merge history or cancel.
          </p>
          {review.map((item) => (
            <Checkbox
              key={item.id}
              checked={approved.includes(item.id)}
              disabled={merge.isPending}
              onChange={(value) =>
                setApproved((current) =>
                  value ? [...current, item.id] : current.filter((id) => id !== item.id),
                )
              }
            >
              <span className="block wrap-anywhere">
                <strong>Save both · {item.label}</strong>
                <br />
                Original: {item.original}
                <br />
                Kept: {item.kept}
              </span>
            </Checkbox>
          ))}
          <button
            type="button"
            className="btn-primary"
            disabled={merge.isPending || review.some((item) => !approved.includes(item.id))}
            onClick={() => submit(target, approved, keptTags)}
          >
            Save history and merge
          </button>
        </>
      ) : (
        <>
          <p className="text-[12px] text-muted">
            Votes and comments move to the post you pick. This post then redirects to it.
          </p>
          <input
            className="input"
            placeholder="Search for the post to keep…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          <ul className="flex flex-col gap-0.5">
            {candidates.map((post) => (
              <li key={post.id}>
                <button
                  type="button"
                  disabled={merge.isPending}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-hover"
                  onClick={() => {
                    if (strayFor(post).length) setChoosing(post);
                    else if (confirm(`Merge into “${post.title}”?`)) submit(post);
                  }}
                >
                  <StatusIcon status={post.status} labelled />
                  <span className="min-w-0 flex-1 truncate">{post.title}</span>
                  <span className="text-[12px] text-faint tabular-nums">{post.voteCount}</span>
                </button>
              </li>
            ))}
            {candidates.length === 0 && (
              <li className="px-2.5 py-1.5 text-[12px] text-faint">No posts found.</li>
            )}
          </ul>
        </>
      )}
      {choosing && choosingBoard && (
        <MoveTagsDialog
          stray={strayFor(choosing)}
          tags={tags}
          board={choosingBoard}
          action="Merge"
          onClose={() => setChoosing(null)}
          onConfirm={(change) => {
            setChoosing(null);
            submit(choosing, [], change(sourceTags));
          }}
        />
      )}
      <ErrorText error={merge.error} />
    </div>
  );
}
