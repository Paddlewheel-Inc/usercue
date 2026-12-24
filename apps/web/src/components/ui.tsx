import { tagColorHex } from "@usercue/shared";
import {
  createContext,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { copyOrPrompt } from "../lib/clipboard";
import { useVoters } from "../lib/queries";
import { useHatSeason } from "../lib/season";
import { ArrowUp, Check, Copy } from "./icons";
import { SeasonHat } from "./SeasonHat";
import { SettingsText } from "./SettingsText";

export function TagChip({
  name,
  color,
  size = "md",
}: {
  name: string;
  color: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={`chip min-w-0 max-w-full overflow-hidden ${size === "sm" ? "h-5 px-1.5 text-[10px]" : ""}`}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: tagColorHex(color) }} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

export function useHoverCard() {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (event: SyntheticEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(rect), 180);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(null), 60);
  };

  return {
    anchor,
    bind: { onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide },
  };
}

export interface HoverPerson {
  name: string;
  avatarUrl: string | null;
}

function uniqueKeys(people: HoverPerson[]) {
  const seen = new Map<string, number>();
  return people.map((person) => {
    const base = `${person.name}|${person.avatarUrl ?? ""}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}|${n}`, person };
  });
}

export function PeopleCard({
  anchor,
  title,
  people,
  footer,
  loading = false,
}: {
  anchor: DOMRect;
  title: string;
  people: HoverPerson[];
  footer?: string;
  loading?: boolean;
}) {
  const below = anchor.top < 180;
  const left = Math.min(Math.max(anchor.left + anchor.width / 2, 136), window.innerWidth - 136);

  return createPortal(
    <div
      role="tooltip"
      style={{
        left,
        top: below ? anchor.bottom + 8 : anchor.top - 8,
        translate: below ? "-50% 0" : "-50% -100%",
      }}
      className="pointer-events-none fixed z-50 w-64 animate-rise rounded-2xl bg-surface p-2.5 shadow-[0_0_0_1px_var(--line),var(--shadow-lg)]"
    >
      <p className="px-1 pb-1.5 text-[10px] font-semibold tracking-wide text-faint uppercase">
        {title}
      </p>
      {loading ? (
        <p className="px-1 py-1 text-[13px] text-muted">Loading…</p>
      ) : (
        <ul className="flex max-h-60 flex-col gap-0.5 overflow-hidden">
          {uniqueKeys(people).map(({ key, person }) => (
            <li key={key} className="flex items-center gap-2 rounded-lg px-1 py-1 text-[13px]">
              <Avatar name={person.name} src={person.avatarUrl} size="sm" />
              <span className="min-w-0 truncate">{person.name}</span>
            </li>
          ))}
        </ul>
      )}
      {footer && <p className="px-1 pt-1.5 text-[11px] text-faint">{footer}</p>}
    </div>,
    document.body,
  );
}

interface VoteButtonProps {
  count: number;
  voted: boolean;
  onClick: () => void;
  compact?: boolean;
  postId?: number;
}

function votersFooter(total: number, shown: number, anonymous: number): string | undefined {
  const parts: string[] = [];
  const more = Math.max(total - anonymous - shown, 0);
  if (more > 0) parts.push(`+${more} more`);
  if (anonymous > 0) parts.push(`${anonymous} anonymous`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export function VoteButton({ count, voted, onClick, compact = false, postId }: VoteButtonProps) {
  const hover = useHoverCard();
  const showCard = postId !== undefined && count > 0 && hover.anchor !== null;
  const { data } = useVoters(postId ?? 0, showCard);
  const votes = `${count} ${count === 1 ? "vote" : "votes"}`;

  return (
    <>
      <button
        type="button"
        aria-pressed={voted}
        aria-label={`Upvote, ${votes}`}
        {...(postId !== undefined ? hover.bind : {})}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClick();
        }}
        className={
          compact
            ? `inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium tabular-nums transition-colors ${
                voted ? "text-accent-text" : "text-muted hover:text-accent-text"
              }`
            : `group/vote inline-flex w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[12px] leading-none font-semibold tabular-nums transition-[transform,background-color,color,box-shadow] duration-150 active:scale-95 ${
                voted
                  ? "animate-pop bg-accent-soft text-accent-text"
                  : "bg-surface text-muted shadow-[var(--shadow)] hover:text-accent-text"
              }`
        }
      >
        <ArrowUp
          width={compact ? 12 : 13}
          height={compact ? 12 : 13}
          strokeWidth={2.25}
          className={
            compact
              ? undefined
              : "transition-transform duration-200 group-hover/vote:-translate-y-0.5"
          }
        />
        {count}
      </button>
      {showCard && hover.anchor && (
        <PeopleCard
          anchor={hover.anchor}
          title={votes}
          people={data?.people ?? []}
          loading={!data}
          footer={data ? votersFooter(data.total, data.people.length, data.anonymous) : undefined}
        />
      )}
    </>
  );
}

const AVATAR_SIZES = {
  xs: "size-4 text-[8px]",
  sm: "size-5 text-[9px]",
  md: "size-6 text-[10px]",
  lg: "size-12 text-sm",
} as const;

function hueFor(name: string): number {
  return [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
}

export function Avatar({
  online = false,
  ...props
}: {
  name: string;
  src?: string | null;
  team?: boolean;
  size?: keyof typeof AVATAR_SIZES;
  online?: boolean;
}) {
  if (!online) return <AvatarImage {...props} />;
  const dot = props.size === "lg" ? "size-3 ring-[2.5px]" : "size-2 ring-2";
  return (
    <span className="relative inline-flex size-fit shrink-0">
      <AvatarImage {...props} />
      <span
        role="img"
        aria-label="Online"
        title="Online"
        className={`absolute right-0 bottom-0 rounded-full bg-emerald-500 ring-bg ${dot}`}
      />
    </span>
  );
}

function AvatarImage({
  name,
  src,
  team = false,
  size = "md",
}: {
  name: string;
  src?: string | null;
  team?: boolean;
  size?: keyof typeof AVATAR_SIZES;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const className = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium text-white ${AVATAR_SIZES[size]} ${
    team ? "ring-1 ring-accent ring-offset-1 ring-offset-surface" : ""
  }`;

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        title={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} object-cover`}
      />
    );
  }

  return (
    <span title={name} style={{ background: `hsl(${hueFor(name)} 45% 48%)` }} className={className}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export function RoleBadge({
  name,
  iconUrl,
  size = "md",
}: {
  name: string;
  iconUrl?: string | null;
  size?: "xs" | "sm" | "md";
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);
  const chip = {
    xs: "h-3.5 gap-0.5",
    sm: "h-4 gap-1",
    md: "h-4 gap-1",
  }[size];
  const iconSize = {
    xs: "size-3.5",
    sm: "size-4",
    md: "size-4",
  }[size];

  const season = useHatSeason();
  const shown = Boolean(iconUrl) && !failed;

  return (
    <span className={`relative inline-flex min-w-0 items-center ${chip}`}>
      {shown && season && <SeasonHat season={season} px={size === "xs" ? 14 : 16} />}
      {shown && (
        <img
          src={iconUrl ?? undefined}
          alt=""
          title={name}
          width={iconSize === "size-3.5" ? 14 : 16}
          height={iconSize === "size-3.5" ? 14 : 16}
          onError={() => setFailed(true)}
          className={`shrink-0 ${iconSize} object-cover`}
        />
      )}
    </span>
  );
}

const ROLE_STACK_SIZES = {
  xs: { px: 14, overlap: 3 },
  sm: { px: 16, overlap: 3 },
  md: { px: 16, overlap: 3 },
  lg: { px: 20, overlap: 4 },
} as const;

function RoleStackIcon({
  role,
  px,
  mask,
}: {
  role: { name: string; iconUrl: string | null };
  px: number;
  mask?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [role.iconUrl]);
  if (!role.iconUrl || failed) return null;
  return (
    <span
      className="flex shrink-0 rounded-full"
      style={{
        width: px,
        height: px,
        ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : null),
      }}
    >
      <img
        src={role.iconUrl}
        alt=""
        title={role.name}
        width={px}
        height={px}
        onError={() => setFailed(true)}
        className="size-full rounded-full object-cover"
      />
    </span>
  );
}

export function RoleStack({
  roles,
  size = "md",
  max = 3,
}: {
  roles: { id: number; name: string; iconUrl: string | null }[];
  size?: keyof typeof ROLE_STACK_SIZES;
  max?: number;
}) {
  const { px, overlap } = ROLE_STACK_SIZES[size];
  const season = useHatSeason();
  const icons = roles.filter((role) => role.iconUrl);
  if (icons.length === 0) return null;
  const shown = icons.slice(0, max);
  const more = icons.length - shown.length;
  const mask = `radial-gradient(circle at calc(100% + ${px / 2 - overlap}px) 50%, transparent ${
    px / 2 + 1
  }px, #000 ${px / 2 + 1.75}px)`;

  return (
    <span
      className="relative inline-flex shrink-0 items-center"
      title={roles.map((role) => role.name).join(", ")}
    >
      {season && <SeasonHat season={season} px={px} />}
      {shown.map((role, index) => (
        <span key={role.id} className="flex" style={{ marginLeft: index === 0 ? 0 : -overlap }}>
          <RoleStackIcon
            role={role}
            px={px}
            mask={index < shown.length - 1 || more > 0 ? mask : undefined}
          />
        </span>
      ))}
      {more > 0 && (
        <span
          className="flex items-center justify-center rounded-full bg-fg/[0.12] text-[8px] text-muted"
          style={{ width: px, height: px, marginLeft: -overlap }}
        >
          +{more}
        </span>
      )}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-20 text-center">
      <p className="text-[13px] font-medium">{title}</p>
      {children && <p className="max-w-xs text-muted">{children}</p>}
    </div>
  );
}

export function LoadError({
  title,
  retrying,
  onRetry,
}: {
  title: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-20 text-center">
      <p className="text-[13px] font-medium">{title}</p>
      <p className="max-w-xs text-muted">Check your connection, then try again.</p>
      <button type="button" className="btn-ghost mt-2" disabled={retrying} onClick={onRetry}>
        {retrying ? "Loading…" : "Try again"}
      </button>
    </div>
  );
}

export function scrollToCentre(element: HTMLElement | null) {
  element?.scrollIntoView({ block: "center" });
}

export function ErrorText({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="text-xs text-rose-500">
      <SettingsText text={error.message} />
    </p>
  ) : null;
}

type Toast = { id: number; message: string; tone: "success" | "error" };
type ToastInput = { message: string; tone?: Toast["tone"] };
const ToastContext = createContext<(toast: ToastInput) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const notify = useCallback((toast: ToastInput) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [
      ...current,
      { id, message: toast.message, tone: toast.tone ?? "success" },
    ]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4000);
  }, []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-[100] flex flex-col gap-2 sm:left-auto sm:max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`rounded-2xl px-4 py-3 text-[13px] shadow-[var(--shadow)] ${
              toast.tone === "error" ? "bg-rose-500 text-white" : "bg-fg text-bg"
            }`}
          >
            <SettingsText
              text={toast.message}
              linkClassName="pointer-events-auto font-medium underline underline-offset-2 focus-visible:outline-current"
            />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function Checkbox({
  checked,
  onChange,
  disabled,
  className = "",
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      className={`relative flex items-start gap-2.5 text-[13px] select-none ${
        disabled ? "pointer-events-none opacity-40" : "cursor-pointer"
      } ${className}`}
    >
      <input
        type="checkbox"
        className="peer absolute top-0 left-0 size-4.5 cursor-pointer opacity-0 outline-none"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden
        className={`mt-px inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color,transform] duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent ${
          checked
            ? "border-accent bg-accent text-white"
            : "border-line bg-surface text-transparent hover:border-muted"
        }`}
      >
        <Check width={10} height={10} strokeWidth={2.75} />
      </span>
      <span className="min-w-0 leading-5">{children}</span>
    </label>
  );
}

export function ShareButton({ url, label = "Share" }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (!(await copyOrPrompt(url, "Copy this link"))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      className="chip text-muted hover:bg-hover hover:text-fg"
      aria-label={label}
      onClick={share}
    >
      {copied ? <Check width={12} height={12} /> : <Copy width={12} height={12} />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div>
      <p className="mb-1.5 px-1 text-[11px] text-muted">{label}</p>
      <div className="flex items-center gap-2 rounded-full bg-hover px-3.5 py-2">
        <code className="min-w-0 flex-1 truncate text-[12px]">{value}</code>
        <button
          type="button"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-fg"
          aria-label="Copy"
          onClick={async () => {
            if (!(await copyOrPrompt(value, label))) return;
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
    </div>
  );
}
