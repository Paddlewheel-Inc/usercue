import { STAFF_PAGE_LIMITS } from "@usercue/shared";
import { type FormEvent, useRef, useState } from "react";
import { Link } from "wouter";
import { Editor } from "../../components/Editor";
import { ChevronDown, Plus, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Avatar, Checkbox, ErrorText } from "../../components/ui";
import { type StaffPageManage, UPLOAD_FAILED, uploadImage } from "../../lib/api";
import {
  useCreateStaffEntry,
  useCreateStaffGroup,
  useDeleteStaffEntry,
  useDeleteStaffGroup,
  useMe,
  useRenameStaffGroup,
  useReorderStaffEntries,
  useReorderStaffGroups,
  useStaffPageManage,
  useToggleStaffPage,
  useUpdateStaffEntry,
} from "../../lib/queries";

type Group = StaffPageManage["groups"][number];
type Member = StaffPageManage["members"][number];
type Entry = StaffPageManage["entries"][number];

const NONE = "none";

interface EntryDraft {
  userId: number;
  groupId: number | null;
  title: string;
  bio: string;
  photoUrl: string;
}

function move(
  items: { id: number }[],
  index: number,
  delta: number,
  save: (ids: number[]) => void,
) {
  const next = index + delta;
  const ids = items.map((item) => item.id);
  const from = ids[index];
  const to = ids[next];
  if (from === undefined || to === undefined) return;
  ids[index] = to;
  ids[next] = from;
  save(ids);
}

function Arrows({
  name,
  index,
  count,
  disabled,
  onMove,
}: {
  name: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (delta: number) => void;
}) {
  const className =
    "inline-flex size-5 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg disabled:opacity-30";
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-label={`Move ${name} up`}
        className={className}
        disabled={disabled || index === 0}
        onClick={() => onMove(-1)}
      >
        <ChevronDown width={12} height={12} className="rotate-180" />
      </button>
      <button
        type="button"
        aria-label={`Move ${name} down`}
        className={className}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(1)}
      >
        <ChevronDown width={12} height={12} />
      </button>
    </div>
  );
}

function DeleteButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-rose-500"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Trash width={13} height={13} />
    </button>
  );
}

function EntryForm({
  initial,
  members,
  groups,
  entry,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: EntryDraft;
  members: Member[];
  groups: Group[];
  entry?: Entry;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (draft: EntryDraft) => void;
  onCancel?: () => void;
}) {
  const { data: me } = useMe();
  const [userId, setUserId] = useState(initial.userId);
  const [group, setGroup] = useState(initial.groupId === null ? NONE : String(initial.groupId));
  const [title, setTitle] = useState(initial.title);
  const [bio, setBio] = useState(initial.bio);
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<Error | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const member = members.find((item) => item.id === userId);
  const name = entry?.name ?? member?.name ?? "";
  const accountPhoto = member ? member.avatarUrl : entry?.photoUrl;

  async function pick(file: File) {
    setBusy(true);
    setUploadError(null);
    try {
      setPhotoUrl(await uploadImage(file));
    } catch (err) {
      setUploadError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({ userId, groupId: group === NONE ? null : Number(group), title, bio, photoUrl });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!entry && (
          <Select
            label="Team member"
            value={String(userId)}
            onChange={(value) => setUserId(Number(value))}
            options={[
              { value: "0", label: "Choose a team member" },
              ...members.map((item) => ({ value: String(item.id), label: item.name })),
            ]}
          />
        )}
        {groups.length > 0 && (
          <Select
            label="Group"
            value={group}
            onChange={setGroup}
            options={[
              { value: NONE, label: "No group" },
              ...groups.map((item) => ({ value: String(item.id), label: item.name })),
            ]}
          />
        )}
      </div>
      <input
        className="input"
        placeholder="Title, for example “Community lead”"
        value={title}
        maxLength={STAFF_PAGE_LIMITS.title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="rounded-2xl bg-hover/60 px-3 pt-2.5 pb-2 transition-colors focus-within:bg-hover">
        <Editor value={bio} onChange={setBio} placeholder="Bio (optional)" mentions />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {name && <Avatar name={name} src={photoUrl || accountPhoto} size="lg" />}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void pick(file);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="btn-ghost"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Uploading…" : "Upload photo"}
        </button>
        {photoUrl && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={() => setPhotoUrl("")}>
            Use account photo
          </button>
        )}
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary h-8 px-3"
          disabled={pending || busy || !userId}
        >
          {!onCancel && <Plus width={12} height={12} />}
          {submitLabel}
        </button>
      </div>
      <p className="text-[11px] text-muted">
        JPEG, PNG, or SVG.
        {me?.uploadLimits.imageBytes ? ` Up to ${me.uploadLimits.imageBytes / 1_000_000} MB.` : ""}
      </p>
      <ErrorText error={uploadError ?? error} />
    </form>
  );
}

function GroupRow({ group, groups, index }: { group: Group; groups: Group[]; index: number }) {
  const rename = useRenameStaffGroup();
  const remove = useDeleteStaffGroup();
  const reorder = useReorderStaffGroups();
  const [name, setName] = useState(group.name);

  return (
    <li className="flex flex-col gap-1.5 border-b py-2.5 last:border-0">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          rename.mutate({ id: group.id, name });
        }}
      >
        <Arrows
          name={group.name}
          index={index}
          count={groups.length}
          disabled={reorder.isPending}
          onMove={(delta) => move(groups, index, delta, (ids) => reorder.mutate(ids))}
        />
        <input
          className="input min-w-0 flex-1"
          aria-label="Group name"
          value={name}
          maxLength={STAFF_PAGE_LIMITS.groupName}
          onChange={(e) => setName(e.target.value)}
          required
        />
        {name.trim() !== group.name && (
          <button type="submit" className="btn-quiet h-7 px-2.5" disabled={rename.isPending}>
            Save
          </button>
        )}
        <DeleteButton
          label={`Delete ${group.name}`}
          disabled={remove.isPending}
          onClick={() => {
            if (confirm(`Delete the group “${group.name}”? Its people stay on the page.`)) {
              remove.mutate(group.id);
            }
          }}
        />
      </form>
      <ErrorText error={rename.error ?? remove.error ?? reorder.error} />
    </li>
  );
}

function EntryList({
  label,
  groupId,
  entries,
  members,
  groups,
}: {
  label: string;
  groupId: number | null;
  entries: Entry[];
  members: Member[];
  groups: Group[];
}) {
  const update = useUpdateStaffEntry();
  const remove = useDeleteStaffEntry();
  const reorder = useReorderStaffEntries();
  const [editing, setEditing] = useState<number | null>(null);

  return (
    <div className="flex flex-col">
      {label && <h3 className="text-[12px] text-muted">{label}</h3>}
      <ul>
        {entries.map((entry, index) =>
          editing === entry.id ? (
            <li key={entry.id} className="border-b py-4 last:border-0">
              <EntryForm
                initial={{ ...entry, photoUrl: entry.customPhotoUrl ?? "" }}
                entry={entry}
                members={members}
                groups={groups}
                submitLabel="Save"
                pending={update.isPending}
                error={update.error}
                onSubmit={({ userId, ...draft }) =>
                  update.mutate({ id: entry.id, ...draft }, { onSuccess: () => setEditing(null) })
                }
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={entry.id} className="flex items-center gap-3 border-b py-3 last:border-0">
              <Arrows
                name={entry.name}
                index={index}
                count={entries.length}
                disabled={reorder.isPending}
                onMove={(delta) =>
                  move(entries, index, delta, (ids) => reorder.mutate({ groupId, ids }))
                }
              />
              <Avatar name={entry.name} src={entry.photoUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{entry.name}</p>
                <p className="truncate text-[12px] text-muted">{entry.title}</p>
                {entry.hidden && (
                  <p className="text-[11px] text-amber-500">Hidden: {entry.hidden}</p>
                )}
              </div>
              <button
                type="button"
                className="btn-quiet h-7 px-2.5"
                onClick={() => setEditing(entry.id)}
              >
                Edit
              </button>
              <DeleteButton
                label={`Remove ${entry.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  if (confirm(`Remove ${entry.name} from the staff page?`)) remove.mutate(entry.id);
                }}
              />
            </li>
          ),
        )}
      </ul>
      <ErrorText error={remove.error ?? reorder.error} />
    </div>
  );
}

export function StaffPageSettings() {
  const { data, isLoading, error } = useStaffPageManage();
  const toggle = useToggleStaffPage();
  const createGroup = useCreateStaffGroup();
  const createEntry = useCreateStaffEntry();
  const [groupName, setGroupName] = useState("");
  const [formKey, setFormKey] = useState(0);

  if (isLoading) return <p className="text-[12px] text-muted">Loading the staff page…</p>;
  if (!data) return <ErrorText error={error} />;

  const available = data.members.filter(
    (member) => !data.entries.some((entry) => entry.userId === member.id),
  );
  const sections = [...data.groups, { id: null, name: data.groups.length ? "No group" : "" }];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <SectionHead title="Staff page">
          A public page that introduces your team. Only team members can be listed.
        </SectionHead>
        <Checkbox
          checked={data.enabled}
          disabled={toggle.isPending}
          onChange={(enabled) => toggle.mutate(enabled)}
        >
          Show the staff page to everyone
        </Checkbox>
        <Link href="/staff" className="w-fit text-[12px] font-medium">
          View page
        </Link>
        <ErrorText error={toggle.error} />
      </section>

      <section className="flex flex-col gap-4">
        <SectionHead title="Groups">
          Optional sections such as Developers or Moderators.
        </SectionHead>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            createGroup.mutate(groupName, { onSuccess: () => setGroupName("") });
          }}
        >
          <input
            className="input min-w-0 flex-1"
            placeholder="Group name"
            value={groupName}
            maxLength={STAFF_PAGE_LIMITS.groupName}
            onChange={(e) => setGroupName(e.target.value)}
            required
          />
          <button type="submit" className="btn-primary h-8 px-3" disabled={createGroup.isPending}>
            <Plus width={12} height={12} />
            Add group
          </button>
        </form>
        <ErrorText error={createGroup.error} />
        {data.groups.length > 0 && (
          <ul>
            {data.groups.map((group, index) => (
              <GroupRow
                key={`${group.id}:${group.name}`}
                group={group}
                groups={data.groups}
                index={index}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <SectionHead title="People">Add a title and a short bio for each person.</SectionHead>
        <EntryForm
          key={formKey}
          initial={{ userId: 0, groupId: null, title: "", bio: "", photoUrl: "" }}
          members={available}
          groups={data.groups}
          submitLabel="Add person"
          pending={createEntry.isPending}
          error={createEntry.error}
          onSubmit={(draft) =>
            createEntry.mutate(draft, { onSuccess: () => setFormKey((n) => n + 1) })
          }
        />
        {data.entries.length === 0 && (
          <p className="text-[12px] text-faint">No one is listed yet.</p>
        )}
        {sections.map((section) => {
          const entries = data.entries.filter((entry) => entry.groupId === section.id);
          if (entries.length === 0) return null;
          return (
            <EntryList
              key={section.id ?? NONE}
              label={section.name}
              groupId={section.id}
              entries={entries}
              members={data.members}
              groups={data.groups}
            />
          );
        })}
      </section>
    </div>
  );
}
