import { Link } from "wouter";
import { useMe } from "../lib/queries";
import { usePostRelease, useReleases, useSetPostRelease } from "../lib/releases";
import { Select } from "./Select";
import { ErrorText } from "./ui";
import { PropertyRow } from "./work";

export function ReleaseRow({ postId, canStatus }: { postId: number; canStatus: boolean }) {
  const { data: current } = usePostRelease(postId);
  const { data } = useReleases();
  const save = useSetPostRelease(postId);
  const releases = data?.releases ?? [];
  if (releases.length === 0) return null;
  const value = current?.release ? String(current.release.id) : "0";
  return (
    <PropertyRow label="Release">
      <div className="flex min-w-0 flex-1 flex-col">
        <Select
          quiet
          label="Release"
          disabled={!canStatus || save.isPending}
          value={value}
          options={[
            { value: "0", label: "None" },
            ...releases.map((release) => ({
              value: String(release.id),
              label: release.releasedAt ? `${release.name} (released)` : release.name,
            })),
          ]}
          onChange={(next) => save.mutate(next === "0" ? null : Number(next))}
        />
        <ErrorText error={save.error} />
      </div>
    </PropertyRow>
  );
}

export function ReleaseNote({ postId }: { postId: number }) {
  const { data: me } = useMe();
  const { data } = usePostRelease(postId, Boolean(me?.releasesPageEnabled));
  const release = data?.release;
  if (!me?.releasesPageEnabled || !release) return null;
  return (
    <Link
      href="/releases"
      className="inline-flex w-fit items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent-text hover:underline"
    >
      {release.releasedAt ? `Shipped in ${release.name}` : `Planned for ${release.name}`}
    </Link>
  );
}
