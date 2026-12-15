import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Alert, Trash } from "../components/icons";
import { Avatar, Empty, ErrorText } from "../components/ui";
import { useCommentAnchor } from "../lib/anchor";
import { isGone } from "../lib/api";
import { dateTimeLabel, timeAgo } from "../lib/format";
import { useDeleteMessage, useMessages, useReadMessages } from "../lib/messages";
import { useMe } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function Messages() {
  const { data: me } = useMe();
  const signedIn = Boolean(me?.user);
  const { data, isLoading, error } = useMessages(signedIn);
  const read = useReadMessages();
  const remove = useDeleteMessage();
  const unread = data?.unread ?? 0;
  const markRead = read.mutate;
  const [arrived, setArrived] = useState<Set<number> | null>(null);

  useEffect(() => {
    if (!data || arrived) return;
    setArrived(
      new Set(data.messages.filter((message) => !message.read).map((message) => message.id)),
    );
  }, [data, arrived]);

  useEffect(() => {
    if (unread > 0) markRead();
  }, [unread, markRead]);

  useCommentAnchor(Boolean(data));
  usePageTitle([me && !signedIn ? "Sign in to see your messages" : "Messages"]);

  if (me && !signedIn) {
    return (
      <Empty title="Sign in to see your messages">
        <Link href="/signin" className="btn-primary mt-3">
          Sign in
        </Link>
      </Empty>
    );
  }
  if (error && (!data || isGone(error))) return <ErrorText error={error} />;
  if (isLoading || !data) return null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Messages</h2>
        <p className="mt-1 text-muted">Private messages from the team. Only you can see them.</p>
      </div>
      {data.messages.length === 0 ? (
        <Empty title="No messages yet" />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.messages.map((message) => (
            <li
              key={message.id}
              id={`message-${message.id}`}
              className={`card flex scroll-mt-24 gap-3 px-4 py-4 ${message.kind === "warning" ? "ring-1 ring-amber-500/50" : message.read && !arrived?.has(message.id) ? "" : "ring-1 ring-accent/40"}`}
            >
              <Avatar name={message.senderName} src={message.senderAvatar} size="md" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] font-medium">{message.senderName}</span>
                  {message.kind === "warning" && (
                    <span className="inline-flex h-5 items-center gap-1 self-center rounded-full bg-amber-500/15 px-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      <Alert width={11} height={11} />
                      Warning
                    </span>
                  )}
                  <time
                    className="text-[11px] text-faint"
                    dateTime={new Date(message.createdAt * 1000).toISOString()}
                    title={dateTimeLabel(message.createdAt)}
                  >
                    {timeAgo(message.createdAt)}
                  </time>
                </div>
                {message.subject && (
                  <p className="text-[14px] font-semibold tracking-tight">{message.subject}</p>
                )}
                <p className="whitespace-pre-line break-words text-[13px] leading-5 text-muted">
                  {message.body}
                </p>
                {message.post &&
                  message.kind !== "removal" &&
                  (message.post.exists ? (
                    <Link
                      href={`/post/${message.post.id}`}
                      className="w-fit text-[12px] text-accent-text hover:underline"
                    >
                      Open “{message.post.title}”
                    </Link>
                  ) : (
                    <p className="text-[12px] text-faint">“{message.post.title}” was deleted.</p>
                  ))}
              </div>
              <button
                type="button"
                aria-label="Delete message"
                title="Delete message"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
                disabled={remove.isPending}
                onClick={() => {
                  if (confirm("Delete this message?")) remove.mutate(message.id);
                }}
              >
                <Trash width={13} height={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={remove.error} />
    </div>
  );
}
