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
        onChange={(visible) => save.mutate(visible)}
      >
        Show my profile to everyone
      </Checkbox>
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
