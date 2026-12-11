import { type FormEvent, useState } from "react";
import { Link, useParams } from "wouter";
import { Editor } from "../components/Editor";
import { ChevronLeft } from "../components/icons";
import { RichText } from "../components/RichText";
import { Avatar, Empty, ErrorText } from "../components/ui";
import { isGone, type StaffProfile } from "../lib/api";
import { can, useMe, useStaffPage, useUpdateStaffBio } from "../lib/queries";
import { usePageTitle } from "../lib/title";

function People({ people }: { people: StaffProfile[] }) {
  return (
    <ul className="grid gap-3 min-[640px]:grid-cols-2">
      {people.map((person) => (
        <li key={person.id}>
          <Link href={`/staff/${person.id}`} className="card lift flex items-center gap-4 p-4">
            <Avatar name={person.name} src={person.photoUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">{person.name}</p>
              {person.title && <p className="truncate text-[12px] text-muted">{person.title}</p>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function BioForm({ person, onDone }: { person: StaffProfile; onDone: () => void }) {
  const save = useUpdateStaffBio();
  const [bio, setBio] = useState(person.bio);

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ id: person.id, bio }, { onSuccess: onDone });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="card px-3 pt-2.5 pb-2">
        <Editor value={bio} onChange={setBio} placeholder="Tell people about yourself" mentions />
      </div>
      <div className="flex items-center justify-end gap-2">
        <button type="button" className="btn-quiet h-8 px-3" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn-primary h-8 px-3" disabled={save.isPending}>
          Save
        </button>
      </div>
      <ErrorText error={save.error} />
    </form>
  );
}

function Profile({ person }: { person: StaffProfile }) {
  const [editing, setEditing] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-8">
      <Link
        href="/staff"
        className="inline-flex h-7 w-fit items-center gap-1 rounded-full px-2.5 text-muted transition-colors hover:bg-hover hover:text-fg"
      >
        <ChevronLeft /> Staff
      </Link>
      <header className="flex items-center gap-4">
        <Avatar name={person.name} src={person.photoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold tracking-tight">{person.name}</h1>
          {person.title && <p className="text-muted">{person.title}</p>}
        </div>
        {person.mine && !editing && (
          <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
            Edit bio
          </button>
        )}
      </header>
      {editing ? (
        <BioForm person={person} onDone={() => setEditing(false)} />
      ) : person.bio ? (
        <RichText html={person.bio} />
      ) : (
        <p className="text-[13px] text-faint">No bio yet.</p>
      )}
    </div>
  );
}

export function Staff() {
  const params = useParams<{ id?: string }>();
  const { data: me } = useMe();
  const { data, isLoading, error } = useStaffPage();
  const person = params.id ? data?.entries.find((entry) => entry.id === Number(params.id)) : null;
  usePageTitle(
    isLoading
      ? null
      : !me?.staffPageEnabled && !data
        ? ["Staff page isn't available"]
        : !data || isGone(error)
          ? ["Couldn't load the staff page"]
          : params.id
            ? [person ? person.name : "Profile not found", "Staff"]
            : ["Staff"],
  );

  if (isLoading) return null;
  if (!me?.staffPageEnabled && !data) return <Empty title="Staff page isn't available" />;
  if (!data || isGone(error)) return <Empty title="Couldn't load the staff page" />;

  if (params.id) {
    if (!person) return <Empty title="Profile not found" />;
    return <Profile key={person.id} person={person} />;
  }

  const editor = can(me, "manage_staff_page") && can(me, "dashboard");
  const ungrouped = data.entries.filter((entry) => entry.groupId === null);

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-10">
      <header className="flex flex-col gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Staff</h1>
          <p className="mt-1 text-muted">The people behind the board.</p>
        </div>
        {!data.enabled && (
          <p className="rounded-2xl bg-hover/70 px-4 py-3 text-[13px] leading-5 text-muted">
            This page isn't public yet.
            {editor && (
              <>
                {" "}
                <Link href="/admin/settings/staff-page" className="font-medium text-fg">
                  Turn it on in Settings
                </Link>{" "}
                when you want everyone to see it.
              </>
            )}
          </p>
        )}
      </header>

      {data.entries.length === 0 && <Empty title="No one is listed yet" />}
      {data.groups.map((group) => (
        <section key={group.id} className="flex flex-col gap-3">
          <h2 className="text-[13px] font-medium">{group.name}</h2>
          <People people={data.entries.filter((entry) => entry.groupId === group.id)} />
        </section>
      ))}
      {ungrouped.length > 0 && <People people={ungrouped} />}
    </div>
  );
}
