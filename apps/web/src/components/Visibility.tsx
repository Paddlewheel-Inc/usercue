import { POST_VISIBILITIES, POST_VISIBILITY_LABELS, type PostVisibility } from "@usercue/shared";
import { useRoleChoices } from "../lib/visibilityQueries";
import { Lock } from "./icons";
import { Select } from "./Select";
import { Checkbox } from "./ui";

export function privacyLabel(post: {
  visibility?: string;
  boardVisibility?: string;
}): string | null {
  if (post.visibility === "staff") return "Staff only";
  if (post.visibility === "roles") return "Private";
  if (post.boardVisibility === "roles") return "Private board";
  if (post.boardVisibility === "members") return "Members only";
  return null;
}

export function PrivateMarker({
  post,
  chip = false,
}: {
  post: { visibility?: string; boardVisibility?: string };
  chip?: boolean;
}) {
  const label = privacyLabel(post);
  if (!label) return null;
  if (chip) {
    return (
      <span className="chip gap-1 text-muted">
        <Lock width={12} height={12} />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center text-faint" title={label}>
      <Lock width={12} height={12} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function RoleChecklist({
  selected,
  onChange,
}: {
  selected: number[];
  onChange: (ids: number[]) => void;
}) {
  const { data: roles = [], isLoading } = useRoleChoices();
  if (isLoading) return <p className="text-[12px] text-muted">Loading roles…</p>;
  return (
    <div className="flex flex-col gap-2">
      {roles.map((role) => (
        <Checkbox
          key={role.id}
          checked={selected.includes(role.id)}
          onChange={(on) =>
            onChange(on ? [...selected, role.id] : selected.filter((id) => id !== role.id))
          }
        >
          {role.name}
        </Checkbox>
      ))}
    </div>
  );
}

export function PostVisibilityPicker({
  visibility,
  roleIds,
  onChange,
  quiet = false,
}: {
  visibility: PostVisibility;
  roleIds: number[];
  onChange: (next: { visibility: PostVisibility; roleIds: number[] }) => void;
  quiet?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <Select
        quiet={quiet}
        label="Who can see this"
        value={visibility}
        options={POST_VISIBILITIES.map((value) => ({
          value,
          label: POST_VISIBILITY_LABELS[value],
          icon: value === "public" ? undefined : <Lock width={13} height={13} />,
        }))}
        onChange={(value) => onChange({ visibility: value, roleIds })}
      />
      {visibility === "roles" && (
        <div className={quiet ? "px-3" : ""}>
          <RoleChecklist
            selected={roleIds}
            onChange={(ids) => onChange({ visibility, roleIds: ids })}
          />
        </div>
      )}
    </div>
  );
}
