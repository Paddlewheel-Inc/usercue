import { ROADMAP_DEFAULTS, roadmapHint, type Status } from "@usercue/shared";
import { type DragEvent, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Plus } from "../components/icons";
import { LoadMore } from "../components/LoadMore";
import { Avatar, Empty, TagChip, useToast, VoteButton } from "../components/ui";
import { PrivateMarker, privacyLabel } from "../components/Visibility";
import { StatusIcon, StatusName } from "../components/WorkflowIcon";
import type { Post } from "../lib/api";
import { excerpt } from "../lib/format";
import { can, useCounts, useMe, useMovePost, usePostPages, useVote } from "../lib/queries";
import { usePageTitle } from "../lib/title";
import { useRoadmapPage, useWorkflow } from "../lib/workflow";

function hueFor(name: string): number {
  return [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
}

const POST_DRAG_TYPE = "application/x-usercue-post";

function liftCard(event: DragEvent<HTMLElement>) {
  const card = event.currentTarget;
  const box = card.getBoundingClientRect();
  const margin = 24;
  const frame = document.createElement("div");
  frame.style.cssText = `position:fixed;top:-10000px;left:0;padding:${margin}px;pointer-events:none`;
  const copy = card.cloneNode(true) as HTMLElement;
  copy.style.cssText = `width:${box.width}px;animation:none;background:var(--raised);box-shadow:var(--shadow-pop);transform:rotate(2deg) scale(1.02)`;
  frame.append(copy);
  document.body.append(frame);
  event.dataTransfer.setDragImage(
    frame,
    event.clientX - box.left + margin,
    event.clientY - box.top + margin,
  );
  requestAnimationFrame(() => frame.remove());
}

function Card({
  post,
  index,
  movable,
  held,
  landed,
  onHold,
}: {
  post: Post;
  index: number;
  movable: boolean;
  held: boolean;
  landed: boolean;
  onHold: (post: Post | null) => void;
}) {
  const vote = useVote();
  const preview = excerpt(post.body);
  const [entrance] = useState(landed ? "animate-land" : "animate-in");
  const look = held
    ? "bg-transparent outline-2 -outline-offset-2 outline-dashed outline-line *:opacity-0"
    : "bg-surface/70 hover:bg-surface";

  return (
    <Link
      href={`/post/${post.id}`}
      style={landed ? undefined : { animationDelay: `${Math.min(index, 12) * 40}ms` }}
      draggable={movable || undefined}
      onDragStart={
        movable
          ? (event: DragEvent<HTMLElement>) => {
              liftCard(event);
              event.dataTransfer.setData(POST_DRAG_TYPE, String(post.id));
              event.dataTransfer.effectAllowed = "move";
              onHold(post);
            }
          : undefined
      }
      onDragEnd={movable ? () => onHold(null) : undefined}
      className={`flex min-w-0 flex-col gap-2.5 rounded-2xl p-4 transition-[background-color,outline-color] ${entrance} ${look}`}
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
  held,
  landed,
  onHold,
  onLand,
}: {
  status: Status;
  name: string;
  hint: string;
  movable: boolean;
  held: Post | null;
  landed: number | null;
  onHold: (post: Post | null) => void;
  onLand: (id: number) => void;
}) {
  const page = usePostPages({ status });
  const { data: counts } = useCounts();
  const move = useMovePost();
  const toast = useToast();
  const [over, setOver] = useState(false);
  const posts = page.data ?? [];
  const accepts = movable && held !== null && held.status !== status;
  const open = accepts && over;

  function onDrop(event: DragEvent) {
    if (!accepts || !held) return;
    event.preventDefault();
    setOver(false);
    onHold(null);
    onLand(held.id);
    move.mutate(
      { post: held, status },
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
        if (!accepts || !event.dataTransfer.types.includes(POST_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false);
      }}
      onDrop={onDrop}
      className={`flex min-w-0 flex-col rounded-3xl p-3 transition-[background-color,box-shadow] duration-200 ${
        open ? "bg-accent-soft ring-2 ring-accent/30" : "bg-hover/55"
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
      <div
        aria-hidden
        className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
          open ? "mb-2.5 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex h-20 items-center justify-center rounded-2xl border-2 border-dashed border-accent/45 text-xs font-medium text-accent-text">
            Move to {name}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        {posts.map((post, i) => (
          <Card
            key={post.id}
            post={post}
            index={i}
            movable={movable}
            held={held?.id === post.id}
            landed={landed === post.id}
            onHold={onHold}
          />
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
  const { data: me } = useMe();
  if (!me) return null;
  return me.roadmapEnabled || me.user?.staff ? <RoadmapBoard /> : <RoadmapHidden />;
}

function RoadmapHidden() {
  usePageTitle(["Roadmap isn't available"]);
  return <Empty title="Roadmap isn't available" />;
}

function RoadmapBoard() {
  const { statuses } = useWorkflow();
  const { data: page } = useRoadmapPage();
  const { data: me } = useMe();
  usePageTitle(page ? [page.title] : null);
  const [location] = useLocation();
  const movable = can(me, "change_post_status") && !location.startsWith("/embed");
  const [held, setHeld] = useState<Post | null>(null);
  const [landed, setLanded] = useState<number | null>(null);
  useEffect(() => {
    if (landed === null) return;
    const timer = window.setTimeout(() => setLanded(null), 2000);
    return () => window.clearTimeout(timer);
  }, [landed]);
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
      {!me?.roadmapEnabled && (
        <p className="rounded-2xl bg-hover/70 px-4 py-3 text-[13px] leading-5 text-muted">
          The roadmap is visible to staff.
          {can(me, "manage_settings") && (
            <>
              {" "}
              <Link href="/admin/settings" className="font-medium text-fg">
                Show the roadmap in Settings
              </Link>{" "}
              when you want everyone to see it.
            </>
          )}
        </p>
      )}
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
              held={held}
              landed={landed}
              onHold={setHeld}
              onLand={setLanded}
            />
          ))}
        </div>
      )}
    </div>
  );
}
