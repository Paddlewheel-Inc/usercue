import { type CSSProperties, type Ref, useEffect, useState } from "react";
import { Link } from "wouter";
import { useReducedMotion } from "../lib/motion";
import { useMe } from "../lib/queries";
import { markRecapNotice, recapNotice } from "../lib/recap";
import { isEmbedded } from "../lib/visitor";
import { Close, Play } from "./icons";

export type Tone = "vivid" | "deep" | "ink";

export const TONES: Record<Tone, string> = {
  vivid: "color-mix(in oklab, var(--accent) 55%, black)",
  deep: "color-mix(in oklab, var(--accent) 38%, black)",
  ink: "color-mix(in oklab, var(--accent) 16%, black)",
};

const COVER =
  "group relative isolate flex h-32 w-full items-center gap-4 overflow-hidden rounded-[22px] px-5 text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-44 sm:gap-5 sm:px-8";

function CoverArt({
  year,
  label,
  note,
  headingId,
}: {
  year: number;
  label: string;
  note: string;
  headingId?: string;
}) {
  const labelClass = "text-[19px] leading-tight font-semibold tracking-tight sm:text-[22px]";
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute -top-20 -right-12 -z-10 size-40 rounded-full bg-accent transition-transform duration-500 group-hover:scale-110 sm:-top-24 sm:-right-16 sm:size-80"
      />
      <span
        aria-hidden="true"
        className="absolute -right-1 -bottom-4 -z-10 text-[64px] leading-none font-extrabold tracking-[-0.07em] sm:-right-2 sm:-bottom-8 sm:text-[150px]"
        style={{ color: TONES.ink }}
      >
        {year}
      </span>
      <span
        className="grid size-14 shrink-0 place-items-center rounded-full bg-white shadow-lg transition-transform duration-200 group-hover:scale-105 group-active:scale-95 sm:size-16"
        style={{ color: TONES.ink }}
      >
        <Play width={24} height={24} className="translate-x-px" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        {headingId ? (
          <h2 id={headingId} className={labelClass}>
            {label}
          </h2>
        ) : (
          <span className={labelClass}>{label}</span>
        )}
        <span className="hidden text-[13px] text-white/90 sm:block">{note}</span>
      </span>
    </>
  );
}

export function RecapCover({
  year,
  onPlay,
  ref,
}: {
  year: number;
  onPlay: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onPlay}
      className={COVER}
      style={{ backgroundColor: TONES.vivid }}
    >
      <CoverArt year={year} label={`Replay your ${year}`} note="One highlight at a time" />
    </button>
  );
}

const CONFETTI_COLORS = [
  "var(--accent)",
  TONES.vivid,
  "color-mix(in oklab, var(--accent) 45%, white)",
  "white",
];

type PieceStyle = CSSProperties & Record<`--${string}`, string>;

const spread = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

const PIECES = Array.from({ length: 40 }, (_, index): { id: number; style: PieceStyle } => {
  const size = 6 + Math.round(spread(index + 1) * 5);
  const style: PieceStyle = {
    left: `${4 + spread(index + 11) * 92}%`,
    top: "50%",
    width: `${size}px`,
    height: `${index % 3 === 0 ? size : Math.round(size * 0.5)}px`,
    borderRadius: index % 3 === 0 ? "9999px" : "2px",
    backgroundColor: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
    animationDelay: `${Math.round(spread(index + 21) * 250)}ms`,
    "--dx": `${Math.round((spread(index + 31) - 0.5) * 140)}px`,
    "--up": `${-50 - Math.round(spread(index + 41) * 90)}px`,
    "--down": `${70 + Math.round(spread(index + 51) * 150)}px`,
    "--spin": `${Math.round((spread(index + 61) - 0.5) * 900)}deg`,
  };
  return { id: index, style };
});

function Confetti() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 -top-24 -bottom-40 z-20 overflow-hidden"
    >
      {PIECES.map((piece) => (
        <span key={piece.id} className="absolute animate-recap-confetti" style={piece.style} />
      ))}
    </span>
  );
}

function RecapNotice({ userId, year }: { userId: number; year: number }) {
  const reduced = useReducedMotion();
  const [first] = useState(() => recapNotice(userId, year));
  const [hidden, setHidden] = useState(first === "dismissed");
  const [party, setParty] = useState(first === "new");

  useEffect(() => {
    if (first !== "new") return;
    markRecapNotice(userId, year, "seen");
    const timer = setTimeout(() => setParty(false), 2400);
    return () => clearTimeout(timer);
  }, [first, userId, year]);

  if (hidden) return null;

  function dismiss() {
    markRecapNotice(userId, year, "dismissed");
    setHidden(true);
  }

  return (
    <section aria-labelledby="recap-ready-title" className="relative animate-in">
      <button
        type="button"
        aria-label="Dismiss the recap notice"
        className="absolute top-3 right-3 z-10 inline-flex size-8 items-center justify-center rounded-full bg-black/25 text-white transition-colors outline-none hover:bg-black/40 focus-visible:ring-2 focus-visible:ring-white"
        onClick={dismiss}
      >
        <Close width={14} height={14} />
      </button>
      <Link
        href={`/recap/${year}`}
        className={COVER}
        style={{ backgroundColor: TONES.vivid }}
        onClick={() => markRecapNotice(userId, year, "dismissed")}
      >
        <CoverArt
          year={year}
          label={`Your ${year} recap is ready`}
          note="Play your year, one highlight at a time"
          headingId="recap-ready-title"
        />
      </Link>
      {party && !reduced && <Confetti />}
    </section>
  );
}

export function RecapReady() {
  const { data: me } = useMe();
  const year = me?.recapEnabled && me.hasRecap ? me.recapYear : null;
  const userId = me?.user?.id ?? null;
  if (year === null || userId === null || isEmbedded()) return null;
  return <RecapNotice key={`${userId}-${year}`} userId={userId} year={year} />;
}
