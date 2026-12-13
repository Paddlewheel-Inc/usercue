import { type ReactNode, useState } from "react";
import { Link, useParams } from "wouter";
import { BotBadge } from "../components/BotBadge";
import { Comment } from "../components/icons";
import { MessageDialog } from "../components/MessageDialog";
import { RichText } from "../components/RichText";
import { Avatar, Empty, ErrorText, LoadError, RoleStack } from "../components/ui";
import { StatusIcon } from "../components/WorkflowIcon";
import { isGone } from "../lib/api";
import { useProfile } from "../lib/communityQueries";
import { shortDate, timeAgo } from "../lib/format";
import { useCanMessage } from "../lib/messages";
import { can, useClearUserBio, useMe } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function Profile() {
  const params = useParams<{ id: string }>();
  const id = /^\d{1,10}$/.test(params.id ?? "") ? Number(params.id) : undefined;
  const { data: me } = useMe();
  const { data: profile, isLoading, error, isFetching, refetch } = useProfile(id);
  const failed = !profile && error !== null && !isGone(error);
  const canMessage = useCanMessage();
  const [messaging, setMessaging] = useState(false);
  const own = me?.user?.id === profile?.id;
  usePageTitle(
    isLoading
      ? null
      : [
          failed
            ? "Couldn't load this profile"
            : !profile || isGone(error)
              ? "Profile not found"
              : profile.hidden && !own
                ? "Private profile"
                : profile.name,
        ],
  );
  const clearBio = useClearUserBio();

  if (isLoading) return null;
  if (failed) {
    return (
      <LoadError
        title="Couldn't load this profile"
        retrying={isFetching}
        onRetry={() => refetch()}
      />
    );
  }
  if (!profile || isGone(error)) return <Empty title="Profile not found" />;
  const message =
    canMessage && !own ? (
      <>
        <button type="button" className="btn-ghost" onClick={() => setMessaging(true)}>
          Message
        </button>
        {messaging && (
          <MessageDialog
            userId={profile.id}
            name={profile.name}
            onClose={() => setMessaging(false)}
          />
        )}
      </>
    ) : null;

  if (profile.hidden) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <Avatar name={profile.name} size="lg" />
        <h1 className="text-lg font-semibold tracking-tight">{profile.name}</h1>
        <p className="text-[13px] text-muted">
          {own
            ? "Your profile is hidden. Show it from your account settings."
            : "This profile is private."}
        </p>
        {own && (
          <Link href="/account" className="btn-ghost">
            Account settings
          </Link>
        )}
        {message}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-center gap-4">
        <Avatar name={profile.name} src={profile.avatarUrl} size="lg" online={profile.online} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight">
            {profile.name}
            {profile.bot && <BotBadge />}
            <RoleStack roles={profile.roles} />
          </h1>
          {profile.title && <p className="text-[13px] text-muted">{profile.title}</p>}
          {profile.staffBio ? (
            <div className="mt-1 max-w-prose text-[13px]">
              <RichText html={profile.staffBio} />
            </div>
          ) : (
            profile.bio && (
              <p className="mt-1 max-w-prose text-[13px] leading-5 break-words whitespace-pre-line text-fg/85">
                {profile.bio}
              </p>
            )
          )}
          <p className="mt-0.5 text-[13px] text-muted">
            Joined {shortDate(profile.joinedAt)}
            {profile.online && <span className="text-emerald-600"> · Online now</span>}
          </p>
          {profile.bio && !own && can(me, "manage_users") && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-quiet h-7 px-2.5 text-[12px]"
                disabled={clearBio.isPending}
                onClick={() => {
                  if (confirm(`Clear ${profile.name}'s bio? They can write a new one later.`)) {
                    clearBio.mutate(profile.id);
                  }
                }}
              >
                Clear bio
              </button>
              <ErrorText error={clearBio.error} />
            </div>
          )}
        </div>
        {own && (
          <Link href="/account" className="btn-ghost">
            Edit
          </Link>
        )}
        {message}
      </header>

      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Suggestions" value={profile.stats.posts} />
        <Stat label="Comments" value={profile.stats.comments} />
        <Stat label="Votes received" value={profile.stats.votesReceived} />
      </dl>

      <Section title="Suggestions" empty="No suggestions yet.">
        {profile.posts.map((post) => (
          <li key={post.id}>
            <Link
              href={`/post/${post.id}`}
              className="flex items-center gap-3 rounded-2xl px-3.5 py-3 transition-colors hover:bg-hover/80"
            >
              <StatusIcon status={post.status} labelled />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{post.title}</span>
                <span className="mt-0.5 block text-xs text-muted">
                  {post.boardName} · {timeAgo(post.createdAt)}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {post.voteCount} {post.voteCount === 1 ? "vote" : "votes"}
              </span>
            </Link>
          </li>
        ))}
      </Section>

      <Section title="Comments" empty="No comments yet.">
        {profile.comments.map((comment) => (
          <li key={comment.id}>
            <Link
              href={`/post/${comment.postId}#comment-${comment.id}`}
              className="flex gap-3 rounded-2xl px-3.5 py-3 transition-colors hover:bg-hover/80"
            >
              <Comment className="mt-0.5 shrink-0 text-faint" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[13px] leading-5">{comment.excerpt}</span>
                <span className="mt-0.5 block truncate text-xs text-muted">
                  on {comment.postTitle} · {timeAgo(comment.createdAt)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </Section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-hover/55 px-4 py-3">
      <dt className="text-[11px] font-medium text-faint">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-[13px] font-medium">{title}</h2>
      {children.length === 0 ? (
        <p className="px-1 text-[13px] text-faint">{empty}</p>
      ) : (
        <ul className="card flex flex-col p-1.5">{children}</ul>
      )}
    </section>
  );
}
