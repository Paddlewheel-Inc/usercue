import { useFollow, useFollowBoard, useSetFollow } from "../lib/followQueries";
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

export function FollowBoardButton({
  board,
}: {
  board: { slug: string; name: string; following: boolean };
}) {
  const save = useFollowBoard(board.slug);
  const toast = useToast();
  const following = save.isPending ? !board.following : board.following;
  return (
    <button
      type="button"
      className={`chip hover:bg-hover hover:text-fg ${following ? "text-accent-text" : "text-muted"}`}
      aria-pressed={following}
      title={
        following
          ? `You get a notification for new suggestions on ${board.name}. Click to stop.`
          : `Get a notification when someone posts on ${board.name}`
      }
      disabled={save.isPending}
      onClick={() =>
        save.mutate(!board.following, {
          onError: (cause) => toast({ message: cause.message, tone: "error" }),
        })
      }
    >
      <Bell width={12} height={12} />
      {following ? "Following board" : "Follow board"}
    </button>
  );
}
