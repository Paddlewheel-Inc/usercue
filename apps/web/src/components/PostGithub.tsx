import { type FormEvent, useEffect, useState } from "react";
import { timeAgo } from "../lib/format";
import {
  useAddGithubLink,
  useAnswerValidation,
  usePostGithub,
  useRefreshGithubLinks,
  useRemoveGithubLink,
  useUpdateGithubLink,
  type ValidationAnswer,
} from "../lib/githubQueries";
import { useUpdatePost } from "../lib/queries";
import { useWorkflow, useWorkflowStatus } from "../lib/workflow";
import { GitHub, Trash } from "./icons";
import { Avatar, Checkbox, ErrorText, useToast } from "./ui";
import { SectionTitle } from "./work";

type GithubData = NonNullable<ReturnType<typeof usePostGithub>["data"]>;
type Link = GithubData["links"][number];

const KIND_LABELS: Record<Link["kind"], string> = {
  issue: "Issue",
  pull: "Pull request",
  release: "Release",
};

const STATE_LABELS: Record<string, string> = {
  open: "Open",
  closed: "Closed",
  draft: "Draft",
  merged: "Merged",
  released: "Released",
  prerelease: "Pre-release",
};

const STATE_TONES: Record<string, string> = {
  open: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  merged: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  released: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  prerelease: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  closed: "bg-rose-500/10 text-rose-500",
};

export const ANSWER_LABELS: Record<ValidationAnswer, string> = {
  yes: "Yes",
  partly: "Partly",
  not_yet: "Not yet",
};
const ANSWERS = Object.keys(ANSWER_LABELS) as ValidationAnswer[];

function StateChip({ state }: { state: string | null }) {
  if (!state) return null;
  return (
    <span
      className={`chip h-5 shrink-0 px-2 text-[10px] ${STATE_TONES[state] ?? "bg-hover text-muted"}`}
    >
      {STATE_LABELS[state] ?? state}
    </span>
  );
}

export function PostDevelopment({
  postId,
  status,
  canTriage,
  canShip,
}: {
  postId: number;
  status: string;
  canTriage: boolean;
  canShip: boolean;
}) {
  const { data } = usePostGithub(postId);
  const [expanded, setExpanded] = useState(false);
  if (!data) return null;
  if (!canTriage && data.links.length === 0) return null;
  const open = !canTriage || expanded;
  return (
    <section className="flex flex-col gap-2">
      <DevelopmentHeader
        postId={postId}
        count={data.links.length}
        canTriage={canTriage}
        open={open}
        onToggle={canTriage ? () => setExpanded(!expanded) : undefined}
      />
      {canTriage && canShip && data.shippable && (
        <ShipPrompt postId={postId} status={status} links={data.links} />
      )}
      {open && (
        <>
          <ul className="-mx-1.5 flex flex-col">
            {data.links.map((link) => (
              <LinkRow key={link.id} postId={postId} link={link} canTriage={canTriage} />
            ))}
          </ul>
          {canTriage && <AddLink postId={postId} />}
        </>
      )}
    </section>
  );
}

function DevelopmentHeader({
  postId,
  count,
  canTriage,
  open,
  onToggle,
}: {
  postId: number;
  count: number;
  canTriage: boolean;
  open: boolean;
  onToggle?: () => void;
}) {
  const refresh = useRefreshGithubLinks(postId);
  return (
    <SectionTitle
      title="Development"
      count={count > 0 ? count : undefined}
      open={open}
      onToggle={onToggle}
    >
      {canTriage && count > 0 && (
        <button
          type="button"
          className="rounded-full px-2.5 py-1 text-[12px] text-faint transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
        >
          {refresh.isPending ? "Checking…" : "Check GitHub"}
        </button>
      )}
    </SectionTitle>
  );
}

function ShipPrompt({ postId, status, links }: { postId: number; status: string; links: Link[] }) {
  const current = useWorkflowStatus(status);
  const { statuses } = useWorkflow();
  const update = useUpdatePost(postId);
  const toast = useToast();
  const target = statuses.find((item) => item.category === "complete");
  if (!target || current.category === "complete") return null;
  const released = links.some((link) => link.state === "released");
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3">
      <p className="min-w-0 flex-1 text-[13px]">
        {released ? "A linked release is published." : "A linked pull request is merged."}{" "}
        <span className="text-muted">Voters get a notice when you mark it shipped.</span>
      </p>
      <button
        type="button"
        className="btn-primary h-8 px-3"
        disabled={update.isPending}
        onClick={() =>
          update.mutate(
            { status: target.id },
            {
              onSuccess: () => toast({ message: `Marked as ${target.name}.` }),
              onError: (e) => toast({ message: e.message, tone: "error" }),
            },
          )
        }
      >
        {update.isPending ? "Saving…" : `Mark as ${target.name.toLowerCase()}`}
      </button>
    </div>
  );
}

function LinkRow({ postId, link, canTriage }: { postId: number; link: Link; canTriage: boolean }) {
  const update = useUpdateGithubLink(postId);
  const remove = useRemoveGithubLink(postId);
  const toast = useToast();
  const fail = (e: Error) => toast({ message: e.message, tone: "error" });
  return (
    <li className="group flex min-w-0 items-start gap-2.5 rounded-xl px-1.5 py-2 transition-colors hover:bg-hover/50">
      <GitHub width={15} height={15} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate text-[13px] font-medium hover:underline"
          >
            {link.title}
          </a>
          <StateChip state={link.state} />
        </div>
        <p className="mt-0.5 truncate text-[11px] text-faint">
          {KIND_LABELS[link.kind]} · {link.repo}
          {link.kind === "release" ? ` ${link.ref}` : `#${link.ref}`}
          {canTriage && (link.public ? " · Public" : " · Staff only")}
          {link.error && (
            <span className="text-amber-600 dark:text-amber-400"> · {link.error}</span>
          )}
        </p>
      </div>
      {canTriage && (
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="btn-quiet h-7 px-2 text-[12px]"
            disabled={update.isPending}
            onClick={() =>
              update.mutate({ linkId: link.id, public: !link.public }, { onError: fail })
            }
          >
            {link.public ? "Make staff only" : "Make public"}
          </button>
          <button
            type="button"
            className="btn-quiet h-7 px-2 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
            aria-label={`Remove ${link.title}`}
            disabled={remove.isPending}
            onClick={() => remove.mutate(link.id, { onError: fail })}
          >
            <Trash />
          </button>
        </div>
      )}
    </li>
  );
}

function AddLink({ postId }: { postId: number }) {
  const add = useAddGithubLink(postId);
  const [url, setUrl] = useState("");
  const [visible, setVisible] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    add.mutate(
      { url: url.trim(), public: visible },
      {
        onSuccess: () => {
          setUrl("");
          setVisible(false);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          className="input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Paste a GitHub issue, pull request, or release link"
          aria-label="GitHub link"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          className="btn-ghost h-9 shrink-0 px-3"
          disabled={!url.trim() || add.isPending}
        >
          {add.isPending ? "Linking…" : "Add link"}
        </button>
      </div>
      <Checkbox checked={visible} onChange={setVisible} className="px-1 text-[12px] text-muted">
        Show this link to everyone
      </Checkbox>
      <ErrorText error={add.error} />
    </form>
  );
}

export function PostValidation({ postId }: { postId: number }) {
  const { data } = usePostGithub(postId);
  if (!data?.validation.open) return null;
  const { validation } = data;
  return (
    <>
      {validation.canAnswer && (
        <ValidationPrompt
          postId={postId}
          mine={validation.mine}
          testing={validation.phase === "testing"}
        />
      )}
      {validation.tally && (
        <ValidationResults tally={validation.tally} responses={validation.responses ?? []} />
      )}
    </>
  );
}

function ValidationPrompt({
  postId,
  mine,
  testing,
}: {
  postId: number;
  mine: { answer: ValidationAnswer; comment: string } | null;
  testing: boolean;
}) {
  const answer = useAnswerValidation(postId);
  const [editing, setEditing] = useState(!mine);
  const [choice, setChoice] = useState<ValidationAnswer | null>(mine?.answer ?? null);
  const [comment, setComment] = useState(mine?.comment ?? "");

  useEffect(() => {
    if (!mine) return;
    setChoice(mine.answer);
    setComment(mine.comment);
  }, [mine]);

  if (mine && !editing) {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-hover/60 px-4 py-3">
        <p className="min-w-0 flex-1 text-[13px]">
          Thanks for telling us. You said{" "}
          <span className="font-medium">{ANSWER_LABELS[mine.answer].toLowerCase()}</span>.
        </p>
        <button type="button" className="btn-quiet h-7 px-2.5" onClick={() => setEditing(true)}>
          Change answer
        </button>
      </section>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!choice) return;
    answer.mutate(
      { answer: choice, comment: comment.trim() },
      { onSuccess: () => setEditing(false) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4">
      <div>
        <h2 className="text-[13px] font-medium">Does this solve your problem?</h2>
        <p className="mt-1 text-[12px] text-muted">
          {testing
            ? "A preview is ready. Try it, then tell the team what still needs work."
            : "This shipped. Your answer helps the team see what still needs work."}
        </p>
      </div>
      <div
        className="flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label="Does this solve your problem?"
      >
        {ANSWERS.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={choice === value}
            className={`h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors ${
              choice === value ? "bg-accent text-white" : "bg-surface hover:bg-hover"
            }`}
            onClick={() => setChoice(value)}
          >
            {ANSWER_LABELS[value]}
          </button>
        ))}
      </div>
      {choice && (
        <textarea
          className="input h-auto min-h-16 resize-none rounded-2xl py-2.5 leading-5"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder={
            choice === "yes" ? "Anything else? (optional)" : "What is still missing? (optional)"
          }
        />
      )}
      <div className="flex items-center gap-2">
        <ErrorText error={answer.error} />
        <div className="flex-1" />
        {mine && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary h-8 px-3"
          disabled={!choice || answer.isPending}
        >
          {answer.isPending ? "Sending…" : "Send answer"}
        </button>
      </div>
    </form>
  );
}

function ValidationResults({
  tally,
  responses,
}: {
  tally: Record<ValidationAnswer, number>;
  responses: NonNullable<GithubData["validation"]["responses"]>;
}) {
  const total = ANSWERS.reduce((sum, value) => sum + tally[value], 0);
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle title="Did it solve the problem?" count={total > 0 ? total : undefined} />
      <div className="grid grid-cols-3 gap-2">
        {ANSWERS.map((value) => (
          <div key={value} className="rounded-2xl bg-hover/60 px-3 py-2.5">
            <p className="text-[11px] text-faint">{ANSWER_LABELS[value]}</p>
            <p className="text-[18px] font-semibold tabular-nums">{tally[value]}</p>
          </div>
        ))}
      </div>
      {total === 0 && (
        <p className="px-1 text-[12px] text-faint">
          No answers yet. Voters are asked once this ships or when you invite them to test.
        </p>
      )}
      {responses.some((item) => item.comment) && (
        <ul className="flex flex-col gap-2 pt-1">
          {responses
            .filter((item) => item.comment)
            .map((item) => (
              <li key={`${item.authorName}-${item.updatedAt}`} className="flex gap-2.5">
                <Avatar name={item.authorName} src={item.authorAvatar} size="sm" />
                <div className="min-w-0">
                  <p className="text-[12px] text-muted">
                    <span className="text-fg">{item.authorName}</span> said{" "}
                    {ANSWER_LABELS[item.answer].toLowerCase()} · {timeAgo(item.updatedAt)}
                  </p>
                  <p className="text-[13px] whitespace-pre-wrap">{item.comment}</p>
                </div>
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}
