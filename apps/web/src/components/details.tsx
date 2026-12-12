import type { ReactNode } from "react";
import { ChevronDown } from "./icons";

export function PropertyRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-9 grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-2">
      <span className="text-[12px] text-faint">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function SectionTitle({
  title,
  count,
  open,
  onToggle,
  children,
}: {
  title: string;
  count?: number | string;
  open?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  const label = (
    <>
      {title}
      {count !== undefined && (
        <span className="text-[12px] font-medium text-faint tabular-nums">{count}</span>
      )}
    </>
  );
  return (
    <div className="flex min-h-6 items-center justify-between gap-3">
      <h2 className="flex flex-1 items-baseline gap-2 text-[13px] font-semibold tracking-tight">
        {onToggle ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex flex-1 items-center gap-2 text-left"
          >
            <ChevronDown
              width={14}
              height={14}
              className={`text-faint transition-transform ${open ? "" : "-rotate-90"}`}
            />
            {label}
          </button>
        ) : (
          label
        )}
      </h2>
      {open !== false && children}
    </div>
  );
}
