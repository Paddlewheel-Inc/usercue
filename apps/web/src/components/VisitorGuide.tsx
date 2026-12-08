import { type ReactNode, useState } from "react";
import { Link } from "wouter";
import { dismissGuide, guideDismissed } from "../lib/onboarding";
import { useMe } from "../lib/queries";
import { ArrowUp, Bell, Close, Plus } from "./icons";

function Step({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-5 text-muted">{children}</span>
      </span>
    </li>
  );
}

export function VisitorGuide() {
  const { data: me } = useMe();
  const [hidden, setHidden] = useState(guideDismissed);
  if (!me?.visitorGuide || me.user?.staff || hidden) return null;

  function close() {
    dismissGuide();
    setHidden(true);
  }

  return (
    <section
      aria-labelledby="guide-title"
      className="card relative flex animate-in flex-col gap-4 px-5 py-4"
    >
      <button
        type="button"
        aria-label="Dismiss the guide"
        className="absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
        onClick={close}
      >
        <Close width={13} height={13} />
      </button>
      <div className="pr-8">
        <h2 id="guide-title" className="text-[14px] font-semibold tracking-tight">
          How it works
        </h2>
        <p className="mt-0.5 text-[12px] text-muted">
          This is where we collect ideas and decide what to build next.
        </p>
      </div>
      <ol className="grid gap-4 sm:grid-cols-3">
        <Step icon={<Plus width={14} height={14} />} title="Share an idea">
          Write a new post below. Similar ideas show up while you type, so you can vote on one
          instead.
        </Step>
        <Step icon={<ArrowUp width={14} height={14} />} title="Vote for what matters">
          Upvote the suggestions you want most. The most wanted rise to the top.
        </Step>
        <Step icon={<Bell width={14} height={14} />} title="Follow along">
          Follow a suggestion to hear when its status changes.
          {me.changelogEnabled && (
            <>
              {" "}
              See what shipped in the{" "}
              <Link href="/changelog" className="text-accent-text hover:underline">
                changelog
              </Link>
              .
            </>
          )}
        </Step>
      </ol>
      <div className="flex justify-end">
        <button type="button" className="btn-quiet h-7 px-3 text-[12px]" onClick={close}>
          Got it
        </button>
      </div>
    </section>
  );
}
