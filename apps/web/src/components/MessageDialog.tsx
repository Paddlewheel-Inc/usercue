import { MESSAGE_LIMITS } from "@usercue/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useSendMessage } from "../lib/messages";
import { ErrorText, useToast } from "./ui";

export function MessageDialog({
  userId,
  name,
  post,
  onClose,
}: {
  userId: number;
  name: string;
  post?: { id: number; title: string };
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const send = useSendMessage();
  const toast = useToast();
  const [subject, setSubject] = useState(post ? `About “${post.title.slice(0, 80)}”` : "");
  const [body, setBody] = useState("");

  useEffect(() => {
    if (!dialog.current?.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.current?.showModal();
    }
    return () => opener.current?.focus();
  }, []);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (send.isPending || !body.trim()) return;
    send.mutate(
      { userId, subject: subject.trim(), body: body.trim(), postId: post?.id ?? null },
      {
        onSuccess: () => {
          toast({ message: `Message sent to ${name}.` });
          onClose();
        },
      },
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="message-title"
      className="card m-auto w-[min(28rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <p id="message-title" className="text-[13px] font-medium">
            Message {name}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            Only {name} can see this. They get a notification and can read it on their Messages
            page.
          </p>
        </div>
        <input
          className="input"
          value={subject}
          maxLength={MESSAGE_LIMITS.subject}
          placeholder="Subject (optional)"
          aria-label="Subject"
          onChange={(e) => setSubject(e.target.value)}
        />
        <textarea
          className="input h-auto min-h-28 resize-none rounded-2xl py-2.5 leading-5"
          value={body}
          maxLength={MESSAGE_LIMITS.body}
          rows={5}
          required
          placeholder="Write your message"
          aria-label="Message"
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <ErrorText error={send.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary h-8 px-4"
            disabled={send.isPending || !body.trim()}
          >
            Send message
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function DeletePostDialog({
  authorName,
  canExplain,
  pending,
  error,
  onDelete,
  onClose,
}: {
  authorName: string;
  canExplain: boolean;
  pending: boolean;
  error: Error | null;
  onDelete: (reason: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!dialog.current?.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.current?.showModal();
    }
    return () => opener.current?.focus();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    onDelete(reason.trim());
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      className="card m-auto w-[min(26rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <p id="delete-title" className="text-[13px] font-medium">
            Delete this post?
          </p>
          <p className="mt-1 text-[12px] text-muted">
            The post and all its comments are deleted. This can't be undone.
          </p>
        </div>
        {canExplain && (
          <label className="flex flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Tell {authorName} why (optional)</span>
            <textarea
              className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
              value={reason}
              maxLength={MESSAGE_LIMITS.reason}
              rows={3}
              placeholder="For example: this is a duplicate of an existing suggestion."
              onChange={(e) => setReason(e.target.value)}
            />
            <span className="px-1 text-[11px] text-faint">
              If you write a reason, {authorName} gets it as a private message.
            </span>
          </label>
        )}
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-quiet h-8 bg-rose-500/10 px-4 text-rose-500 hover:bg-rose-500/15"
            disabled={pending}
          >
            Delete post
          </button>
        </div>
      </form>
    </dialog>
  );
}
