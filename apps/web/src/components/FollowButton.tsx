import { useFollow, useSetFollow } from "../lib/followQueries";
import { Bell } from "./icons";
import { useToast } from "./ui";

export function FollowButton({ postId }: { postId: number }) {
  const { data } = useFollow(postId);
  const save = useSetFollow(postId);
  const toast = useToast();
  if (!data?.signedIn) return null;

  const following = save.isPending ? !data.following : data.following;
  return (
    <button
      type="button"
      className={`chip hover:bg-hover hover:text-fg ${following ? "text-accent-text" : "text-muted"}`}
      aria-pressed={following}
      title={
        following
          ? "You get updates about this suggestion. Click to stop."
          : "Get updates when the status changes or the team replies"
      }
      disabled={save.isPending}
      onClick={() =>
        save.mutate(!data.following, {
          onError: (cause) => toast({ message: cause.message, tone: "error" }),
        })
      }
    >
      <Bell width={12} height={12} />
      {following ? "Following" : "Follow"}
    </button>
  );
}
