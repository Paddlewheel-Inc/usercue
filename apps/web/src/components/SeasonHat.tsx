import type { Season } from "@usercue/shared";
import type { ComponentType } from "react";

const OUTLINE = "rgb(0 0 0 / 0.18)";

function SantaHat() {
  return (
    <svg viewBox="0 0 24 20" className="size-full overflow-visible" aria-hidden>
      <path
        d="M3.5 14.5C4.5 8 9 3.2 15 3c3.4-.1 5.3 2 5.6 5.2l-2.6.8c-.6-1.8-1.9-2.5-3.3-2.1-2.6.8-3.9 4.1-4.4 7.6z"
        fill="#dc2626"
        stroke={OUTLINE}
        strokeWidth="0.6"
      />
      <rect
        x="1.6"
        y="13.4"
        width="12.6"
        height="4.4"
        rx="2.2"
        fill="#fff"
        stroke={OUTLINE}
        strokeWidth="0.6"
      />
      <circle cx="20.2" cy="9.6" r="2.5" fill="#fff" stroke={OUTLINE} strokeWidth="0.6" />
    </svg>
  );
}

function WitchHat() {
  return (
    <svg viewBox="0 0 24 20" className="size-full overflow-visible" aria-hidden>
      <path
        d="M7.5 15.5 11 3.5c.4-1.4 1.6-2.2 3.2-1.9l2.6.6-2.4 1.2L16.5 15.5z"
        fill="#581c87"
        stroke={OUTLINE}
        strokeWidth="0.6"
      />
      <path d="M8.6 12.6h7.1l.5 2.1H8z" fill="#f97316" />
      <ellipse
        cx="12"
        cy="16.3"
        rx="10.5"
        ry="2.4"
        fill="#581c87"
        stroke={OUTLINE}
        strokeWidth="0.6"
      />
    </svg>
  );
}

function BunnyEars() {
  return (
    <svg viewBox="0 0 24 20" className="size-full overflow-visible" aria-hidden>
      <g transform="rotate(-14 8 12)">
        <ellipse cx="8" cy="9" rx="3" ry="8" fill="#fff" stroke={OUTLINE} strokeWidth="0.6" />
        <ellipse cx="8" cy="9.6" rx="1.5" ry="5.8" fill="#f9a8d4" />
      </g>
      <g transform="rotate(14 16 12)">
        <ellipse cx="16" cy="9" rx="3" ry="8" fill="#fff" stroke={OUTLINE} strokeWidth="0.6" />
        <ellipse cx="16" cy="9.6" rx="1.5" ry="5.8" fill="#f9a8d4" />
      </g>
    </svg>
  );
}

const HATS: Record<
  Season,
  { draw: ComponentType; width: number; left: number; top: number; tilt: number }
> = {
  christmas: { draw: SantaHat, width: 1.05, left: -0.22, top: -0.58, tilt: -14 },
  halloween: { draw: WitchHat, width: 1.15, left: -0.08, top: -0.72, tilt: -8 },
  easter: { draw: BunnyEars, width: 1, left: 0, top: -0.66, tilt: 0 },
};

export function SeasonHat({ season, px }: { season: Season; px: number }) {
  const hat = HATS[season];
  const Draw = hat.draw;
  const width = px * hat.width;
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute z-10"
      style={{
        width,
        height: (width * 20) / 24,
        left: px * hat.left,
        top: px * hat.top,
        transform: `rotate(${hat.tilt}deg)`,
      }}
    >
      <Draw />
    </span>
  );
}
