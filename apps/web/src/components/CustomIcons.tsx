import { Link } from "wouter";
import { useCustomIcons } from "../lib/customize";

export function CustomIconChoices({
  selected,
  onPick,
  label = "Your icons",
}: {
  selected: string | null;
  onPick: (url: string) => void;
  label?: string;
}) {
  const { data: icons = [] } = useCustomIcons();

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[10px] font-medium text-faint">{label}</span>
      {icons.length === 0 ? (
        <p className="text-[11px] text-muted">
          No icons yet.{" "}
          <Link href="/admin/settings/icons" className="text-accent-text hover:underline">
            Upload one
          </Link>
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {icons.map((icon) => (
            <button
              key={icon.id}
              type="button"
              aria-label={icon.name}
              aria-pressed={selected === icon.url}
              title={icon.name}
              onClick={() => onPick(icon.url)}
              className={`inline-flex size-9 items-center justify-center rounded-xl border transition-colors ${selected === icon.url ? "border-accent-text/50 bg-accent-soft" : "border-transparent bg-hover/60 hover:bg-hover"}`}
            >
              <img src={icon.url} alt="" className="size-[18px] rounded-[3px] object-contain" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
