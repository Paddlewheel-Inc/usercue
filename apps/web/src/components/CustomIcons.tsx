import { type IconChoice, WORKFLOW_ICON_GROUPS, WORKFLOW_ICON_LABELS } from "@usercue/shared";
import { Link } from "wouter";
import { useCustomIcons } from "../lib/customize";
import { WorkflowGlyph } from "./WorkflowIcon";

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

export function IconPicker({
  value,
  onPick,
  disabled,
}: {
  value: string;
  onPick: (icon: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {WORKFLOW_ICON_GROUPS.filter((group) => group.label !== "Original").map((group) => (
        <div key={group.label} className="flex flex-col gap-2">
          <span className="text-[10px] font-medium text-faint">{group.label}</span>
          <div className="flex flex-wrap gap-1.5">
            {group.icons.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={WORKFLOW_ICON_LABELS[item]}
                aria-pressed={value === item}
                title={WORKFLOW_ICON_LABELS[item]}
                disabled={disabled}
                onClick={() => onPick(item)}
                className={`inline-flex size-9 items-center justify-center rounded-xl border transition-colors ${value === item ? "border-accent-text/50 bg-accent-soft" : "border-transparent bg-hover/60 hover:bg-hover"}`}
              >
                <WorkflowGlyph icon={item} color="currentColor" size={18} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <CustomIconChoices selected={value} onPick={onPick} />
      {value && (
        <button
          type="button"
          className="btn-quiet h-7 w-fit px-2.5"
          disabled={disabled}
          onClick={() => onPick("")}
        >
          Remove icon
        </button>
      )}
    </div>
  );
}

export function IconPreview({ icon, size = 18 }: { icon: string; size?: number }) {
  if (!icon) return null;
  return <WorkflowGlyph icon={icon as IconChoice} color="currentColor" size={size} />;
}
