import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import followClip from "../assets/guide/follow.mp4";
import postClip from "../assets/guide/post.mp4";
import voteClip from "../assets/guide/vote.mp4";
import { dismissGuide, guideDismissed } from "../lib/onboarding";
import { useMe } from "../lib/queries";
import { ArrowUp, Bell, Close, Plus } from "./icons";

interface Clip {
  src: string;
  title: string;
}

const reducedMotion = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

function Preview({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element || reducedMotion()) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) element.play().catch(() => undefined);
      else element.pause();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <video
      ref={video}
      src={src}
      className="block aspect-[1574/1080] w-full"
      loop
      muted
      playsInline
      preload={reducedMotion() ? "metadata" : "none"}
    />
  );
}

function ClipDialog({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={clip.title}
      className="card m-auto w-[min(60rem,calc(100%-1.5rem))] animate-rise p-2 backdrop:bg-black/70"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
    >
      <video
        src={clip.src}
        className="block w-full rounded-xl"
        controls
        autoPlay={!reducedMotion()}
        loop
        muted
        playsInline
      />
      <div className="flex justify-end pt-2">
        <button
          type="button"
          className="btn-quiet h-7 px-3 text-[12px]"
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}

function Step({
  icon,
  title,
  clip,
  onWatch,
  children,
}: {
  icon: ReactNode;
  title: string;
  clip: string;
  onWatch: (clip: Clip) => void;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-5 text-muted">{children}</span>
        <button
          type="button"
          aria-label={`Enlarge the video: ${title}`}
          className="lift mt-2 block w-full cursor-zoom-in overflow-hidden rounded-xl"
          onClick={() => onWatch({ src: clip, title })}
        >
          <Preview src={clip} />
        </button>
      </span>
    </li>
  );
}

export function VisitorGuide() {
  const { data: me } = useMe();
  const [hidden, setHidden] = useState(guideDismissed);
  const [watching, setWatching] = useState<Clip | null>(null);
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
        <Step
          icon={<Plus width={14} height={14} />}
          title="Share an idea"
          clip={postClip}
          onWatch={setWatching}
        >
          Write a new post below. Similar ideas show up while you type, so you can vote on one
          instead.
        </Step>
        <Step
          icon={<ArrowUp width={14} height={14} />}
          title="Vote"
          clip={voteClip}
          onWatch={setWatching}
        >
          Vote for the suggestions you want. Those with the most votes are listed first.
        </Step>
        <Step
          icon={<Bell width={14} height={14} />}
          title="Follow along"
          clip={followClip}
          onWatch={setWatching}
        >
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
      {watching && <ClipDialog clip={watching} onClose={() => setWatching(null)} />}
    </section>
  );
}
