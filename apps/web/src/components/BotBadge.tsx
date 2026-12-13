export function BotBadge({ size = "sm" }: { size?: "xs" | "sm" }) {
  const px = size === "xs" ? 14 : 16;
  return (
    <span className="inline-flex shrink-0" title="Bot">
      <svg width={px} height={px} viewBox="0 0 16 16" role="img" aria-label="Bot">
        <circle cx="8" cy="8" r="8" className="fill-fg" />
        <circle cx="8" cy="3.1" r="0.95" className="fill-bg" />
        <path d="M8 3.6v1.6" strokeWidth="1.1" strokeLinecap="round" className="stroke-bg" />
        <rect x="3.6" y="5.2" width="8.8" height="6.6" rx="2" className="fill-bg" />
        <circle cx="6.3" cy="8.4" r="1" className="fill-fg" />
        <circle cx="9.7" cy="8.4" r="1" className="fill-fg" />
      </svg>
    </span>
  );
}
