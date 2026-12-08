import { ROADMAP_DEFAULTS, roadmapHint, type Status } from "@usercue/shared";
import { type DragEvent, useState } from "react";
import { Link, useLocation } from "wouter";
import { Plus } from "../components/icons";
import { LoadMore } from "../components/LoadMore";
import { Avatar, TagChip, useToast, VoteButton } from "../components/ui";
import { PrivateMarker, privacyLabel } from "../components/Visibility";
import { StatusIcon, StatusName } from "../components/WorkflowIcon";
import type { Post } from "../lib/api";
import { excerpt } from "../lib/format";
import { can, useCounts, useMe, useMovePost, usePostPages, useVote } from "../lib/queries";
import { useRoadmapPage, useWorkflow } from "../lib/workflow";

function hueFor(name: string): number {
  return [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
}

const POST_DRAG_TYPE = "application/x-usercue-post";

function Card({ post, index, movable }: { post: Post; index: number; movable: boolean }) {
  const vote = useVote();
  const preview = excerpt(post.body);
  const [dragging, setDragging] = useState(false);

  return (
    <Link
      href={`/post/${post.id}`}
      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
      draggable={movable || undefined}
      onDragStart={
        movable
          ? (event: DragEvent) => {
              event.dataTransfer.setData(POST_DRAG_TYPE, JSON.stringify([post.id, post.status]));
              event.dataTransfer.effectAllowed = "move";
              setDragging(true);
            }
          : undefined
      }
      onDragEnd={movable ? () => setDragging(false) : undefined}
      className={`flex min-w-0 animate-in flex-col gap-2.5 rounded-2xl bg-surface/70 p-4 transition-[background-color,opacity] hover:bg-surface ${
        dragging ? "opacity-40" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <span
            className="size-3.5 shrink-0 rounded-full"
            style={{ background: `hsl(${hueFor(post.boardName)} 45% 52%)` }}
          />
          <span className="truncate">{post.boardName}</span>
        </span>
        <VoteButton
          compact
          postId={post.id}
          count={post.voteCount}
          voted={post.voted}
          onClick={() => vote.mutate(post.id)}
        />
      </div>
      <span className="flex items-start gap-1.5 text-[13px] leading-5 font-medium">
        {privacyLabel(post) && (
          <span className="mt-1">
            <PrivateMarker post={post} />
          </span>
        )}
        <span className="min-w-0">{post.title}</span>
      </span>
      {post.tags.length > 0 && (
        <span className="flex min-w-0 flex-wrap gap-1">
          {post.tags.slice(0, 3).map((tag) => (
            <TagChip key={tag.id} name={tag.name} color={tag.color} size="sm" />
          ))}
        </span>
      )}
      {preview && <p className="line-clamp-2 text-xs leading-5 text-muted">{preview}</p>}
      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
        <Avatar name={post.authorName} src={post.authorAvatar} size="xs" />
        <span className="truncate">{post.authorName}</span>
      </span>
    </Link>
  );
}

function Lane({
  status,
  name,
  hint,
  movable,
}: {
  status: Status;
  name: string;
  hint: string;
  movable: boolean;
}) {
  const page = usePostPages({ status });
  const { data: counts } = useCounts();
  const move = useMovePost();
  const toast = useToast();
  const [over, setOver] = useState(false);
  const posts = page.data ?? [];

  const isPostDrag = (event: DragEvent) =>
    movable && event.dataTransfer.types.includes(POST_DRAG_TYPE);

  function onDrop(event: DragEvent) {
    if (!isPostDrag(event)) return;
    event.preventDefault();
    setOver(false);
    const [id, from] = JSON.parse(event.dataTransfer.getData(POST_DRAG_TYPE)) as [number, string];
    if (!id || from === status) return;
    move.mutate(
      { id, status },
      {
        onSuccess: () => toast({ message: `Moved to ${name}` }),
        onError: (error) => toast({ message: error.message, tone: "error" }),
      },
    );
  }

  return (
    <section
      aria-label={name}
      onDragOver={(event) => {
        if (!isPostDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false);
      }}
      onDrop={onDrop}
      className={`flex min-w-0 flex-col rounded-3xl p-3 transition-colors ${
        over ? "bg-hover ring-2 ring-accent/40" : "bg-hover/55"
      }`}
    >
      <header className="mb-3 flex items-baseline justify-between gap-2 px-2 pt-1">
        <div>
          <h2 className="flex items-center gap-2 text-[13px] font-medium">
            <StatusIcon status={status} />
            <StatusName status={status} />
            <span className="text-faint tabular-nums">
              {counts?.[status] ?? (page.isSuccess ? posts.length : "")}
            </span>
          </h2>
          <p className="mt-1 text-xs text-muted">{hint}</p>
        </div>
      </header>
      <div className="flex flex-col gap-2.5">
        {posts.map((post, i) => (
          <Card key={post.id} post={post} index={i} movable={movable} />
        ))}
        <LoadMore page={page} />
        {page.isSuccess && posts.length === 0 && (
          <p className="px-2 py-10 text-center text-xs text-faint">Nothing in this lane yet</p>
        )}
      </div>
    </section>
  );
}

const COLUMNS = ["", "md:grid-cols-1", "md:grid-cols-2", "md:grid-cols-3"];

export function Roadmap() {
  const { statuses } = useWorkflow();
  const { data: page } = useRoadmapPage();
  const { data: me } = useMe();
  const [location] = useLocation();
  const movable = can(me, "change_post_status") && !location.startsWith("/embed");
  const intro = page ? page.intro : ROADMAP_DEFAULTS.intro;
  const lanes = statuses.filter((item) => item.roadmap);
  const scroll = lanes.length > 3;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <div className={page ? undefined : "invisible"}>
          <h2 className="text-lg font-semibold tracking-tight">
            {page?.title ?? ROADMAP_DEFAULTS.title}
          </h2>
          {intro && <p className="mt-1 text-muted">{intro}</p>}
        </div>
        <Link href="/?new=1" className="btn-primary">
          <Plus /> New
        </Link>
      </div>
      {lanes.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-xs text-faint">
          <p>Nothing on the roadmap yet</p>
          {can(me, "manage_settings") && (
            <Link href="/admin/settings/workflow" className="text-accent-text hover:underline">
              Choose roadmap statuses in Settings, Workflow
            </Link>
          )}
        </div>
      ) : (
        <div
          className={
            scroll
              ? "-mx-1 flex snap-x items-start gap-4 overflow-x-auto px-1 pb-2 *:w-[min(20rem,85vw)] *:shrink-0 *:snap-start"
              : `grid items-start gap-4 ${COLUMNS[lanes.length]}`
          }
        >
          {lanes.map((lane) => (
            <Lane
              key={lane.id}
              status={lane.id}
              name={lane.name}
              hint={roadmapHint(lane)}
              movable={movable}
            />
          ))}
        </div>
      )}
    </div>
  );
}
