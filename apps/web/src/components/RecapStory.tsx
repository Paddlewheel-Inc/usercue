import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "../lib/motion";
import type { RecapData } from "../lib/recap";
import { ArrowUp, Check, ChevronLeft, ChevronRight, Close, Pause, Play } from "./icons";
import { Logo } from "./PublicLayout";

type Tone = "vivid" | "deep" | "ink";

const TONES: Record<Tone, string> = {
  vivid: "color-mix(in oklab, var(--accent) 55%, black)",
  deep: "color-mix(in oklab, var(--accent) 38%, black)",
  ink: "color-mix(in oklab, var(--accent) 16%, black)",
};
const TONE_ORDER: Tone[] = ["vivid", "deep", "ink"];

interface Scene {
  key: string;
  ms: number;
  says: string;
  body: (tone: Tone) => ReactNode;
}

const MONTH = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" });
const MONTH_LETTER = new Intl.DateTimeFormat(undefined, { month: "narrow", timeZone: "UTC" });
const MONTHS = Array.from({ length: 12 }, (_, index) => ({
  month: index + 1,
  letter: MONTH_LETTER.format(new Date(Date.UTC(2000, index, 1))),
}));
const monthName = (month: number) => MONTH.format(new Date(Date.UTC(2000, month - 1, 1)));
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;
const at = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

const STRIP = Array.from({ length: 20 }, (_, id) => ({ id, digit: id % 10 }));
const ARROWS = Array.from({ length: 16 }, (_, id) => ({
  id,
  left: ((id * 0.618) % 1) * 90,
  rest: ((id * 0.382) % 1) * 70,
  size: 8 + ((id * 5) % 10),
  delay: ((id * 7) % 16) * 175,
  accent: id % 4 === 0,
}));
const DOTS = Array.from({ length: 40 }, (_, id) => ({
  id,
  delay: 200 + ((id * 97) % 1400),
  accent: id % 7 === 3,
}));

function Digit({ digit, delay, still }: { digit: number; delay: number; still: boolean }) {
  const strip = useRef<HTMLSpanElement>(null);
  const end = `translateY(${-(10 + digit) * 5}%)`;
  useEffect(() => {
    if (still) return;
    const roll = strip.current?.animate?.([{ transform: "translateY(0)" }, { transform: end }], {
      duration: 1500,
      delay,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "backwards",
    });
    return () => roll?.cancel();
  }, [end, delay, still]);
  return (
    <span className="inline-block h-[1em] overflow-y-clip">
      <span ref={strip} className="flex flex-col" style={{ transform: end }}>
        {STRIP.map((cell) => (
          <span key={cell.id} className="h-[1em]">
            {cell.digit}
          </span>
        ))}
      </span>
    </span>
  );
}

function Odometer({ value, delay, still }: { value: number; delay: number; still: boolean }) {
  const chars = [...value.toLocaleString()];
  let order = 0;
  const cells = chars.map((char, index) => {
    const place = chars.length - index;
    if (!/\d/.test(char)) return { place, char, digit: null, delay: delay + 500 };
    return { place, char, digit: Number(char), delay: delay + order++ * 80 };
  });
  return (
    <span className="inline-flex">
      {cells.map((cell) =>
        cell.digit === null ? (
          <span key={cell.place} className="animate-recap-fade" style={at(cell.delay)}>
            {cell.char}
          </span>
        ) : (
          <Digit key={cell.place} digit={cell.digit} delay={cell.delay} still={still} />
        ),
      )}
    </span>
  );
}

function Big({
  value,
  still,
  delay = 200,
  max = 46,
}: {
  value: number;
  still: boolean;
  delay?: number;
  max?: number;
}) {
  const length = value.toLocaleString().length;
  return (
    <div
      className="leading-none font-extrabold tracking-[-0.06em] tabular-nums"
      style={{ fontSize: `${Math.min(max, 84 / (length * 0.6))}cqw` }}
    >
      <Odometer value={value} delay={delay} still={still} />
    </div>
  );
}

function Words({ text, delay = 0, step = 60 }: { text: string; delay?: number; step?: number }) {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, id) => ({ word, id }));
  return words.map(({ word, id }) => (
    <span
      key={id}
      className="-mb-[0.14em] mr-[0.24em] inline-block overflow-y-clip pb-[0.14em] align-bottom last:mr-0"
    >
      <span className="inline-block animate-recap-rise" style={at(delay + Math.min(id, 24) * step)}>
        {word}
      </span>
    </span>
  ));
}

function Caption({ children, delay = 700 }: { children: ReactNode; delay?: number }) {
  return (
    <p
      className="mt-[3cqw] animate-recap-fade text-[6.6cqw] leading-[1.12] font-semibold tracking-[-0.02em]"
      style={at(delay)}
    >
      {children}
    </p>
  );
}

function Small({ children, delay = 1000 }: { children: ReactNode; delay?: number }) {
  return (
    <p
      className="mt-[3cqw] animate-recap-fade text-[4.4cqw] leading-snug font-medium text-white/90"
      style={at(delay)}
    >
      {children}
    </p>
  );
}

function Bottom({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col justify-end px-[8cqw] pt-[26cqw] pb-[14cqw]">
      {children}
    </div>
  );
}

function Intro({ year, siteName }: { year: number; siteName: string }) {
  const digits = [...String(year)].map((digit, id) => ({ digit, id }));
  return (
    <>
      <span
        className="absolute top-[24cqw] -right-[38cqw] size-[100cqw] animate-recap-grow rounded-full bg-accent"
        style={at(100)}
      />
      <span
        className="absolute top-[86cqw] right-[10cqw] size-[22cqw] animate-recap-grow rounded-full border-[2.2cqw] border-white"
        style={at(500)}
      />
      <span className="absolute top-[22cqw] left-[8cqw] animate-recap-fade" style={at(150)}>
        <Logo wordmark={false} large theme="dark" />
      </span>
      <Bottom>
        <p
          className="animate-recap-fade text-[6.6cqw] leading-[1.15] font-semibold tracking-[-0.02em]"
          style={at(300)}
        >
          Your year on {siteName}
        </p>
        <p className="-ml-[1cqw] flex text-[35cqw] leading-[0.9] font-extrabold tracking-[-0.07em]">
          {digits.map(({ digit, id }) => (
            <span key={id} className="inline-block shrink-0 overflow-y-clip">
              <span className="inline-block animate-recap-rise" style={at(450 + id * 110)}>
                {digit}
              </span>
            </span>
          ))}
        </p>
        <Small delay={1400}>Tap to go forward, or hold to pause.</Small>
      </Bottom>
    </>
  );
}

function Shared({ posts, still }: { posts: number; still: boolean }) {
  const rows = Array.from({ length: Math.min(posts, 4) }, (_, id) => ({
    id,
    width: 78 - ((id * 17) % 34),
  }));
  return (
    <>
      <div className="absolute inset-x-[8cqw] top-[26cqw] flex flex-col gap-[2.6cqw]">
        {rows.map((row) => (
          <div
            key={row.id}
            className="flex animate-recap-slide items-center gap-[3cqw] rounded-[3.5cqw] bg-white/10 p-[2.6cqw]"
            style={at(150 + row.id * 120)}
          >
            <span
              className="grid size-[9cqw] shrink-0 place-items-center rounded-[2.4cqw] bg-accent"
              style={{ color: TONES.ink }}
            >
              <ArrowUp className="size-[5cqw]" strokeWidth={2.2} />
            </span>
            <span
              className="h-[2.6cqw] rounded-full bg-white/35"
              style={{ width: `${row.width}%` }}
            />
          </div>
        ))}
      </div>
      <Bottom>
        <Big value={posts} still={still} />
        <Caption>{posts === 1 ? "suggestion shared" : "suggestions shared"}</Caption>
      </Bottom>
    </>
  );
}

function Backed({ votes, still }: { votes: number; still: boolean }) {
  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        {ARROWS.map((arrow) => (
          <span
            key={arrow.id}
            className={`absolute ${still ? "" : "animate-recap-drift"} ${arrow.accent ? "text-accent" : "text-white/25"}`}
            style={{
              left: `${arrow.left}%`,
              bottom: still ? `${arrow.rest}%` : 0,
              width: `${arrow.size}cqw`,
              height: `${arrow.size}cqw`,
              animationDelay: `${arrow.delay}ms`,
            }}
          >
            <ArrowUp className="size-full" strokeWidth={2} />
          </span>
        ))}
      </div>
      <Bottom>
        <Big value={votes} still={still} />
        <Caption>{votes === 1 ? "vote on your suggestions" : "votes on your suggestions"}</Caption>
      </Bottom>
    </>
  );
}

function Shipped({
  shipped,
  posts,
  still,
}: {
  shipped: number;
  posts: RecapData["shippedPosts"];
  still: boolean;
}) {
  return (
    <>
      <ul className="absolute inset-x-[8cqw] top-[26cqw] flex flex-col gap-[3.2cqw]">
        {posts.slice(0, 4).map((post, index) => (
          <li
            key={post.id}
            className="flex animate-recap-slide items-center gap-[3cqw]"
            style={at(250 + index * 180)}
          >
            <span
              className="grid size-[8cqw] shrink-0 animate-recap-pop place-items-center rounded-full bg-accent"
              style={{ ...at(420 + index * 180), color: TONES.ink }}
            >
              <Check className="size-[4.6cqw]" strokeWidth={2.4} />
            </span>
            <span className="min-w-0 truncate text-[4.8cqw] font-medium">{post.title}</span>
          </li>
        ))}
      </ul>
      <span
        className="absolute top-[84cqw] -right-[14cqw] grid size-[52cqw] animate-recap-pop place-items-center rounded-full bg-accent"
        style={{ ...at(150), color: TONES.ink }}
      >
        <Check className="size-[26cqw]" strokeWidth={2.2} />
      </span>
      <Bottom>
        <Big value={shipped} still={still} />
        <Caption>of your ideas shipped</Caption>
      </Bottom>
    </>
  );
}

function Activity({
  votes,
  comments,
  tone,
  still,
}: {
  votes: number;
  comments: number;
  tone: Tone;
  still: boolean;
}) {
  const votesLabel = votes === 1 ? "vote cast" : "votes cast";
  const commentsLabel = comments === 1 ? "comment written" : "comments written";
  if (votes === 0 || comments === 0) {
    return (
      <Bottom>
        <Big value={votes || comments} still={still} />
        <Caption>{votes ? votesLabel : commentsLabel}</Caption>
      </Bottom>
    );
  }
  return (
    <>
      <div className="absolute inset-x-0 top-0 bottom-1/2 flex flex-col justify-end px-[8cqw] pb-[6cqw]">
        <Big value={votes} still={still} max={34} />
        <Caption delay={600}>{votesLabel}</Caption>
      </div>
      <div
        className="absolute inset-x-0 top-1/2 bottom-0 animate-recap-lift px-[8cqw] pt-[7cqw]"
        style={{ ...at(1100), backgroundColor: TONES[tone === "ink" ? "vivid" : "ink"] }}
      >
        <Big value={comments} still={still} delay={1500} max={34} />
        <Caption delay={1900}>{commentsLabel}</Caption>
      </div>
    </>
  );
}

function Busiest({ month }: { month: number }) {
  return (
    <>
      <div className="absolute inset-x-[8cqw] top-[26cqw] flex h-[62cqw] items-end gap-[1.6cqw]">
        {MONTHS.map((item, index) => {
          const peak = item.month === month;
          return (
            <div
              key={item.month}
              className="flex h-full flex-1 flex-col items-center justify-end gap-[2cqw]"
            >
              <span
                className={`w-full origin-bottom animate-recap-tall rounded-full ${peak ? "h-full bg-accent" : "h-[26%] bg-white/15"}`}
                style={at(peak ? 700 : 150 + index * 45)}
              />
              <span
                className={`text-[3.6cqw] font-semibold ${peak ? "text-white" : "text-white/70"}`}
              >
                {item.letter}
              </span>
            </div>
          );
        })}
      </div>
      <Bottom>
        <Caption delay={900}>Your busiest month was</Caption>
        <p className="mt-[1cqw] text-[15cqw] leading-[0.95] font-extrabold tracking-[-0.05em]">
          <Words text={monthName(month)} delay={1150} />
        </p>
      </Bottom>
    </>
  );
}

function Favourite({
  post,
  status,
  still,
}: {
  post: NonNullable<RecapData["topPost"]>;
  status: string;
  still: boolean;
}) {
  const size =
    post.title.length > 70
      ? "text-[6.4cqw]"
      : post.title.length > 36
        ? "text-[8cqw]"
        : "text-[10cqw]";
  return (
    <>
      <div
        className="absolute top-[26cqw] left-[8cqw] flex w-[40cqw] animate-recap-pop flex-col items-center gap-[2cqw] rounded-[7cqw] border-[1cqw] border-white/30 py-[5cqw]"
        style={at(150)}
      >
        <ArrowUp className="size-[13cqw]" strokeWidth={2} />
        <span className="text-[14cqw] leading-none font-extrabold tracking-[-0.05em] tabular-nums">
          <Odometer value={post.votes} delay={400} still={still} />
        </span>
      </div>
      <Bottom>
        <p className="animate-recap-fade text-[4.6cqw] font-medium text-white/90" style={at(500)}>
          Your most popular suggestion
        </p>
        <p className={`mt-[3cqw] ${size} leading-[1.05] font-bold tracking-[-0.03em] break-words`}>
          <Words text={post.title} delay={700} step={45} />
        </p>
        <p
          className="mt-[5cqw] flex animate-recap-fade flex-wrap items-center gap-[3cqw] text-[4.4cqw] font-medium"
          style={at(1600)}
        >
          <span
            className="rounded-full bg-white px-[3.2cqw] py-[1.2cqw] font-semibold"
            style={{ color: TONES.ink }}
          >
            {status}
          </span>
          <span>{count(post.votes, "vote", "votes")}</span>
        </p>
      </Bottom>
    </>
  );
}

function Home({ board }: { board: NonNullable<RecapData["topBoard"]> }) {
  const size = board.name.length > 18 ? "text-[11cqw]" : "text-[15cqw]";
  return (
    <>
      <span
        className="absolute top-[18cqw] -right-[46cqw] size-[96cqw] animate-recap-grow rounded-full border-[12cqw] border-accent"
        style={at(100)}
      />
      <Bottom>
        <Caption delay={300}>You posted most on</Caption>
        <p
          className={`mt-[2cqw] ${size} leading-[0.95] font-extrabold tracking-[-0.05em] break-words`}
        >
          <Words text={board.name} delay={600} />
        </p>
        <Small delay={1300}>{count(board.posts, "suggestion", "suggestions")} there</Small>
      </Bottom>
    </>
  );
}

function Community({
  year,
  community,
  still,
}: {
  year: number;
  community: RecapData["community"];
  still: boolean;
}) {
  return (
    <>
      <div className="absolute inset-x-[8cqw] top-[26cqw] grid grid-cols-8 gap-[3cqw]">
        {DOTS.map((dot) => (
          <span
            key={dot.id}
            className={`aspect-square animate-recap-pop rounded-full ${dot.accent ? "bg-accent" : "bg-white/20"}`}
            style={at(dot.delay)}
          />
        ))}
      </div>
      <Bottom>
        <Caption delay={200}>In {year},</Caption>
        <Big value={community.people} still={still} delay={500} max={40} />
        <Caption delay={1100}>
          {community.people === 1 ? "person took part" : "people took part"}
        </Caption>
        <Small delay={1400}>
          They shared {count(community.posts, "suggestion", "suggestions")}, and{" "}
          {community.shipped.toLocaleString()} shipped.
        </Small>
      </Bottom>
    </>
  );
}

function Outro({ year, siteName }: { year: number; siteName: string }) {
  return (
    <>
      <span
        className="absolute top-[20cqw] -right-[26cqw] size-[58cqw] animate-recap-grow rounded-full bg-accent"
        style={at(100)}
      />
      <div className="absolute inset-x-[8cqw] top-[64cqw]">
        <p className="text-[14cqw] leading-[0.95] font-extrabold tracking-[-0.05em]">
          <Words text={`That was your ${year}.`} delay={250} step={90} />
        </p>
        <Small delay={900}>Thanks for helping shape {siteName}.</Small>
      </div>
    </>
  );
}

function scenesFor(
  data: RecapData,
  siteName: string,
  statusName: (id: string) => string,
  still: boolean,
): Scene[] {
  const scenes: Scene[] = [
    {
      key: "intro",
      ms: 3800,
      says: `Your ${data.year} on ${siteName}.`,
      body: () => <Intro year={data.year} siteName={siteName} />,
    },
  ];
  if (data.posts > 0) {
    scenes.push({
      key: "posts",
      ms: 4800,
      says: `You shared ${count(data.posts, "suggestion", "suggestions")}.`,
      body: () => <Shared posts={data.posts} still={still} />,
    });
  }
  if (data.votesReceived > 0) {
    scenes.push({
      key: "backed",
      ms: 4800,
      says: `Your suggestions got ${count(data.votesReceived, "vote", "votes")}.`,
      body: () => <Backed votes={data.votesReceived} still={still} />,
    });
  }
  if (data.shipped > 0) {
    scenes.push({
      key: "shipped",
      ms: 5200,
      says: `${data.shipped.toLocaleString()} of your ideas shipped.`,
      body: () => <Shipped shipped={data.shipped} posts={data.shippedPosts} still={still} />,
    });
  }
  if (data.votesCast + data.comments > 0) {
    scenes.push({
      key: "activity",
      ms: 5600,
      says: `You cast ${count(data.votesCast, "vote", "votes")} and wrote ${count(data.comments, "comment", "comments")}.`,
      body: (tone) => (
        <Activity votes={data.votesCast} comments={data.comments} tone={tone} still={still} />
      ),
    });
  }
  const busiest = data.busiestMonth;
  if (busiest !== null) {
    scenes.push({
      key: "month",
      ms: 4800,
      says: `Your busiest month was ${monthName(busiest)}.`,
      body: () => <Busiest month={busiest} />,
    });
  }
  const top = data.topPost;
  if (top) {
    scenes.push({
      key: "top",
      ms: 6000,
      says: `Your most popular suggestion was ${top.title}, with ${count(top.votes, "vote", "votes")}.`,
      body: () => <Favourite post={top} status={statusName(top.status)} still={still} />,
    });
  }
  const board = data.topBoard;
  if (board) {
    scenes.push({
      key: "board",
      ms: 4600,
      says: `You posted most on ${board.name}.`,
      body: () => <Home board={board} />,
    });
  }
  scenes.push(
    {
      key: "community",
      ms: 5200,
      says: `In ${data.year}, ${count(data.community.people, "person", "people")} took part.`,
      body: () => <Community year={data.year} community={data.community} still={still} />,
    },
    {
      key: "outro",
      ms: 0,
      says: `That was your ${data.year}.`,
      body: () => <Outro year={data.year} siteName={siteName} />,
    },
  );
  return scenes;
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
      className="group relative isolate flex h-32 w-full items-center gap-4 overflow-hidden rounded-[22px] px-5 text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-44 sm:gap-5 sm:px-8"
      style={{ backgroundColor: TONES.vivid }}
    >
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
        <span className="text-[19px] leading-tight font-semibold tracking-tight sm:text-[22px]">
          Replay your {year}
        </span>
        <span className="hidden text-[13px] text-white/90 sm:block">One highlight at a time</span>
      </span>
    </button>
  );
}

const ROUND =
  "grid size-10 shrink-0 place-items-center rounded-full text-white outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white";

export function RecapStory({
  data,
  siteName,
  statusName,
  onClose,
}: {
  data: RecapData;
  siteName: string;
  statusName: (id: string) => string;
  onClose: () => void;
}) {
  const still = useReducedMotion();
  const scenes = scenesFor(data, siteName, statusName, still);
  const last = scenes.length - 1;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const dialog = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const progress = useRef(0);
  const press = useRef(0);
  const scene = scenes[Math.min(index, last)];
  const ms = scene?.ms ?? 0;
  const running = !paused && !holding && !hidden;

  const go = useCallback(
    (target: number) => {
      progress.current = 0;
      if (bar.current) bar.current.style.transform = "scaleX(0)";
      setPaused(false);
      setIndex(Math.max(0, Math.min(target, last)));
    },
    [last],
  );

  useEffect(() => {
    if (!running || ms <= 0) return;
    let frameId = 0;
    let before = performance.now();
    const tick = (now: number) => {
      progress.current = Math.min(progress.current + (now - before) / ms, 1);
      before = now;
      if (bar.current) bar.current.style.transform = `scaleX(${progress.current})`;
      if (progress.current >= 1) go(index + 1);
      else frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [running, ms, index, go]);

  useEffect(() => {
    for (const animation of frame.current?.getAnimations?.({ subtree: true }) ?? []) {
      if (running && animation.playState === "paused") animation.play();
      else if (!running && animation.playState === "running") animation.pause();
    }
  }, [running]);

  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    dialog.current?.focus();
    return () => {
      root.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        go(index + 1);
      } else if (event.key === "ArrowLeft") {
        go(index - 1);
      } else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index, onClose]);

  const trapFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const buttons = [...(dialog.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const first = buttons[0];
    const final = buttons[buttons.length - 1];
    if (!first || !final) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog.current)) {
      event.preventDefault();
      final.focus();
    } else if (!event.shiftKey && active === final) {
      event.preventDefault();
      first.focus();
    }
  };

  const pressStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest("button")) return;
    press.current = performance.now();
    setHolding(true);
  };
  const pressEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!press.current) return;
    const held = performance.now() - press.current;
    press.current = 0;
    setHolding(false);
    if (held > 280) return;
    const box = event.currentTarget.getBoundingClientRect();
    go(event.clientX - box.left < box.width * 0.3 ? index - 1 : index + 1);
  };
  const pressCancel = () => {
    press.current = 0;
    setHolding(false);
  };

  if (!scene) return null;
  const tone = TONE_ORDER[index % TONE_ORDER.length] ?? "ink";
  const fill = (position: number) =>
    position < index ? 1 : position > index ? 0 : ms > 0 ? progress.current : 1;

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/85 backdrop-blur-sm">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={`Your ${data.year} on ${siteName}`}
        tabIndex={-1}
        onKeyDown={trapFocus}
        className="flex items-center gap-5 outline-none"
      >
        <button
          type="button"
          aria-label="Previous"
          onClick={() => go(index - 1)}
          className={`${ROUND} hidden bg-white/10 sm:grid`}
        >
          <ChevronLeft width={18} height={18} />
        </button>
        <div
          ref={frame}
          onPointerDown={pressStart}
          onPointerUp={pressEnd}
          onPointerCancel={pressCancel}
          onPointerLeave={pressCancel}
          onContextMenu={(event) => event.preventDefault()}
          className="relative h-dvh w-screen touch-manipulation overflow-hidden text-white transition-colors duration-500 select-none [container-type:size] [-webkit-touch-callout:none] sm:aspect-[9/16] sm:h-[min(92dvh,880px)] sm:w-auto sm:rounded-[28px] sm:shadow-2xl"
          style={{ backgroundColor: TONES[tone] }}
        >
          <div
            key={scene.key}
            className={`absolute inset-0 ${still ? "[&_*]:[animation-delay:0s]!" : ""}`}
            aria-hidden="true"
          >
            {scene.body(tone)}
          </div>
          <div className="absolute inset-x-0 top-0 flex flex-col gap-2 px-[4cqw] pt-[4cqw]">
            <div className="flex gap-1">
              {scenes.map((item, position) => (
                <span
                  key={item.key}
                  className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30"
                >
                  <span
                    ref={position === index ? bar : undefined}
                    className="block h-full origin-left bg-white"
                    style={{ transform: `scaleX(${fill(position)})` }}
                  />
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-white/90">
                {siteName}
              </span>
              {ms > 0 && (
                <button
                  type="button"
                  aria-label={paused ? "Play" : "Pause"}
                  onClick={() => setPaused((value) => !value)}
                  className={ROUND}
                >
                  {paused ? <Play width={16} height={16} /> : <Pause width={16} height={16} />}
                </button>
              )}
              <button type="button" aria-label="Close" onClick={onClose} className={ROUND}>
                <Close width={18} height={18} />
              </button>
            </div>
          </div>
          {index === last && (
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 px-[8cqw] pb-[12cqw]">
              <button
                type="button"
                onClick={() => go(0)}
                className="h-12 rounded-full bg-white text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                style={{ color: TONES.ink }}
              >
                Replay your {data.year}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-12 rounded-full text-[15px] font-semibold text-white ring-1 ring-white/50 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
              >
                See your summary
              </button>
            </div>
          )}
          <p className="sr-only" aria-live="polite">
            {scene.says}
          </p>
        </div>
        <button
          type="button"
          aria-label="Next"
          onClick={() => go(index + 1)}
          disabled={index === last}
          className={`${ROUND} hidden bg-white/10 disabled:invisible sm:grid`}
        >
          <ChevronRight width={18} height={18} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
