import { Link } from "wouter";
import { useProfileVisibility, useSetProfileVisibility } from "../lib/communityQueries";
import { Checkbox, ErrorText } from "./ui";

export function ProfileVisibility() {
  const { data } = useProfileVisibility();
  const save = useSetProfileVisibility();
  if (!data) return null;

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Profile</h2>
        <p className="mt-1 text-[12px] text-muted">
          Your profile lists your suggestions and comments with a few stats. When it is hidden,
          people only see your name. Your email address is never shown.
        </p>
      </div>
      <Checkbox
        checked={data.visible}
        disabled={save.isPending}
        onChange={(visible) => save.mutate({ visible })}
      >
        Show my profile to everyone
      </Checkbox>
      {data.onlineIndicators && (
        <Checkbox
          checked={data.showOnline && data.visible}
          disabled={save.isPending || !data.visible}
          onChange={(showOnline) => save.mutate({ showOnline })}
        >
          <span className="flex flex-col">
            <span>Show when I'm online</span>
            <span className="text-[11px] text-muted">
              A green dot appears on your picture while you're using the site. It only shows while
              your profile is visible.
            </span>
          </span>
        </Checkbox>
      )}
      <Link
        href={`/profile/${data.id}`}
        className="w-fit px-1 text-[12px] text-accent-text hover:underline"
      >
        View my profile
      </Link>
      <ErrorText error={save.error} />
    </section>
  );
}
