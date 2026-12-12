import { type FormEvent, useState } from "react";
import { timeAgo } from "../lib/format";
import {
  useAddPreview,
  useInviteTesters,
  usePostPreviews,
  useRemovePreview,
  useUpdatePreview,
} from "../lib/previewQueries";
import { SectionTitle } from "./details";
import { ArrowUpRight, Trash } from "./icons";
import { Checkbox, ErrorText, useToast } from "./ui";

type PreviewData = NonNullable<ReturnType<typeof usePostPreviews>["data"]>;
type Preview = PreviewData["previews"][number];

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function PostPreviews({ postId, canTriage }: { postId: number; canTriage: boolean }) {
  const { data } = usePostPreviews(postId);
  const [expanded, setExpanded] = useState(false);
  if (!data) return null;
  if (!canTriage && data.previews.length === 0) return null;
  const open = !canTriage || expanded;
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle
        title="Try it"
        count={data.previews.length > 0 ? data.previews.length : undefined}
        open={open}
        onToggle={canTriage ? () => setExpanded(!expanded) : undefined}
      />
      {!canTriage && (
        <p className="px-1 text-[12px] text-muted">
          The team shared a preview. Try it and tell them if it solves your problem.
        </p>
      )}
      {open && data.previews.length > 0 && (
        <ul className="-mx-1.5 flex flex-col">
          {data.previews.map((preview) => (
            <PreviewRow key={preview.id} postId={postId} preview={preview} canTriage={canTriage} />
          ))}
        </ul>
      )}
      {open && canTriage && data.invite && data.previews.length > 0 && (
        <InvitePrompt postId={postId} invite={data.invite} />
      )}
      {open && canTriage && <AddPreview postId={postId} />}
    </section>
  );
}

function PreviewRow({
  postId,
  preview,
  canTriage,
}: {
  postId: number;
  preview: Preview;
  canTriage: boolean;
}) {
  const update = useUpdatePreview(postId);
  const remove = useRemovePreview(postId);
  const toast = useToast();
  const fail = (e: Error) => toast({ message: e.message, tone: "error" });
  return (
    <li className="group flex min-w-0 items-start gap-2.5 rounded-xl px-1.5 py-2 transition-colors hover:bg-hover/50">
      <ArrowUpRight width={15} height={15} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <a
          href={preview.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="block truncate text-[13px] font-medium hover:underline"
        >
          {preview.label}
        </a>
        <p className="mt-0.5 truncate text-[11px] text-faint">
          {hostOf(preview.url)}
          {canTriage && (preview.public ? " · Everyone" : " · Followers and voters")}
        </p>
      </div>
      {canTriage && (
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="btn-quiet h-7 px-2 text-[12px]"
            disabled={update.isPending}
            onClick={() =>
              update.mutate({ previewId: preview.id, public: !preview.public }, { onError: fail })
            }
          >
            {preview.public ? "Followers only" : "Show to everyone"}
          </button>
          <button
            type="button"
            className="btn-quiet h-7 px-2 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
            aria-label={`Remove ${preview.label}`}
            disabled={remove.isPending}
            onClick={() => remove.mutate(preview.id, { onError: fail })}
          >
            <Trash />
          </button>
        </div>
      )}
    </li>
  );
}

function InvitePrompt({
  postId,
  invite,
}: {
  postId: number;
  invite: NonNullable<PreviewData["invite"]>;
}) {
  const send = useInviteTesters(postId);
  const toast = useToast();
  const people = `${invite.audience} ${invite.audience === 1 ? "person follows" : "people follow"}`;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3">
      <p className="min-w-0 flex-1 text-[13px]">
        Ask followers and voters to try the preview.{" "}
        <span className="text-muted">
          {people} or voted.
          {invite.last &&
            ` Last asked ${timeAgo(invite.last.at)} (${invite.last.recipients} notified).`}
        </span>
      </p>
      <button
        type="button"
        className="btn-primary h-8 px-3"
        disabled={send.isPending || invite.audience === 0}
        onClick={() => {
          if (!confirm("Notify followers and voters that a preview is ready?")) return;
          send.mutate(undefined, {
            onSuccess: (result) =>
              toast({
                message: `Invited ${result.notified} ${result.notified === 1 ? "person" : "people"} to test.`,
              }),
            onError: (e) => toast({ message: e.message, tone: "error" }),
          });
        }}
      >
        {send.isPending ? "Sending…" : "Invite to test"}
      </button>
    </div>
  );
}

function AddPreview({ postId }: { postId: number }) {
  const add = useAddPreview(postId);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [visible, setVisible] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!label.trim() || !url.trim()) return;
    add.mutate(
      { label: label.trim(), url: url.trim(), public: visible },
      {
        onSuccess: () => {
          setLabel("");
          setUrl("");
          setVisible(false);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="input sm:max-w-44"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label, like Beta build"
          aria-label="Preview label"
          maxLength={80}
        />
        <input
          className="input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://staging.example.com"
          aria-label="Preview link"
          type="url"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          className="btn-ghost h-9 shrink-0 px-3"
          disabled={!label.trim() || !url.trim() || add.isPending}
        >
          {add.isPending ? "Adding…" : "Add preview"}
        </button>
      </div>
      <Checkbox checked={visible} onChange={setVisible} className="px-1 text-[12px] text-muted">
        Show this preview to everyone, not just followers and voters
      </Checkbox>
      <ErrorText error={add.error} />
    </form>
  );
}
