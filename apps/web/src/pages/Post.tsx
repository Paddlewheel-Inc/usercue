import { Link, useLocation, useParams } from "wouter";
import { ChevronLeft } from "../components/icons";
import { PostDetail } from "../components/PostDetail";
import { isGone } from "../lib/api";
import { usePost } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function PostPage() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { data: post, isLoading, error } = usePost(Number(id));
  usePageTitle(
    isLoading
      ? null
      : [post?.title ?? (error && !isGone(error) ? "Couldn't load this post" : "Post not found")],
  );

  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-8">
      <Link
        href={post ? `/board/${post.board}` : "/"}
        className="inline-flex h-7 w-fit items-center gap-1 rounded-full px-2.5 text-muted transition-colors hover:bg-hover hover:text-fg"
      >
        <ChevronLeft /> All feedback
      </Link>
      <PostDetail key={id} id={Number(id)} onDeleted={() => navigate("/")} />
    </div>
  );
}
