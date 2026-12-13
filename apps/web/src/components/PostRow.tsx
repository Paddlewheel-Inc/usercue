import { Link } from "wouter";
import type { Post } from "../lib/api";
import { shortDate } from "../lib/format";
import { useVote } from "../lib/queries";
import { BotBadge } from "./BotBadge";
import { Archive, Comment, Pin } from "./icons";
import { Avatar, RoleStack, TagChip, VoteButton } from "./ui";
import { PrivateMarker } from "./Visibility";
import { StatusIcon } from "./WorkflowIcon";

interface PostRowProps {
  post: Post;
  href: string;
  active?: boolean;
  compact?: boolean;
  index?: number;
}

export function PostRow({ post, href, active = false, compact = false, index = 0 }: PostRowProps) {
  const vote = useVote();
  const toggle = () => vote.mutate(post.id);
  const delay = { animationDelay: `${Math.min(index, 12) * 35}ms` };

  if (compact) {
    return (
      <Link
        href={href}
        style={delay}
        className={`flex min-w-0 animate-in items-start gap-3 rounded-2xl py-3 pr-3.5 transition-colors ${
          active ? "bg-surface pl-3 shadow-[var(--shadow)]" : "pl-3.5 hover:bg-hover/80"
        }`}
      >
        {active && <span className="mt-1 h-7 w-1 shrink-0 rounded-full bg-accent" />}
        <div className="min-w-0 flex-1">
          <PostTitle post={post} />
          {post.tags.length > 0 && (
            <div className="mt-1.5 flex w-full min-w-0 flex-wrap gap-1">
              {post.tags.slice(0, 3).map((tag) => (
                <TagChip key={tag.id} name={tag.name} color={tag.color} size="sm" />
              ))}
            </div>
          )}
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
            <Avatar name={post.authorName} src={post.authorAvatar} size="xs" />
            <span className="truncate">{post.authorName}</span>
            {post.authorKind === "bot" && <BotBadge size="xs" />}
            <RoleStack roles={post.authorRoles} size="xs" />
            <span className="text-faint">·</span>
            <span className="shrink-0">{shortDate(post.createdAt)}</span>
            {post.status !== "open" && <StatusIcon status={post.status} size={12} labelled />}
            {post.commentCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-faint">
                <Comment width={11} height={11} />
                {post.commentCount}
              </span>
            )}
          </div>
        </div>
        <VoteButton
          compact
          postId={post.id}
          count={post.voteCount}
          voted={post.voted}
          onClick={toggle}
        />
      </Link>
    );
  }

  return (
    <Link
      href={href}
      style={delay}
      className="card lift flex w-full min-w-0 animate-in items-center gap-3 px-3.5 py-3.5"
    >
      <VoteButton postId={post.id} count={post.voteCount} voted={post.voted} onClick={toggle} />
      <div className="min-w-0 flex-1">
        <PostTitle post={post} />
        {post.tags.length > 0 && (
          <div className="mt-1.5 flex w-full min-w-0 flex-wrap gap-1">
            {post.tags.slice(0, 3).map((tag) => (
              <TagChip key={tag.id} name={tag.name} color={tag.color} size="sm" />
            ))}
          </div>
        )}
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          <Avatar name={post.authorName} src={post.authorAvatar} size="xs" />
          <span className="truncate">{post.authorName}</span>
          {post.authorKind === "bot" && <BotBadge size="xs" />}
          <RoleStack roles={post.authorRoles} size="xs" />
          <span className="text-faint">·</span>
          <span className="shrink-0">{shortDate(post.createdAt)}</span>
          {post.status !== "open" && (
            <>
              <span className="text-faint">·</span>
              <StatusIcon status={post.status} size={12} labelled />
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

function PostTitle({ post }: { post: Post }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {post.pinned && (
        <span className="inline-flex shrink-0 items-center text-accent-text" title="Pinned">
          <Pin width={12} height={12} />
          <span className="sr-only">Pinned</span>
        </span>
      )}
      {post.archived && (
        <span className="inline-flex shrink-0 items-center text-faint" title="Archived">
          <Archive width={12} height={12} />
          <span className="sr-only">Archived</span>
        </span>
      )}
      <PrivateMarker post={post} />
      <span className="truncate text-[13px] font-medium">{post.title}</span>
    </div>
  );
}
