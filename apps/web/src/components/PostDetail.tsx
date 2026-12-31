import { isEmptyHtml, LIMITS, type Status, tagColorHex } from "@usercue/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useCommentAnchor } from "../lib/anchor";
import { type Comment, isGone } from "../lib/api";
import {
  useArchivePost,
  useLockComments,
  usePinComment,
  usePinPost,
} from "../lib/communityQueries";
import { useDraft } from "../lib/drafts";
import { getSavedName, saveName, shortDate, timeAgo } from "../lib/format";
import { useCanMessage } from "../lib/messages";
import {
  can,
  useAddComment,
  useAuthMethods,
  useBoards,
  useDeleteComment,
  useDeletePost,
  useEditComment,
  useMe,
  usePost,
  useTags,
  useUpdatePost,
  useVote,
} from "../lib/queries";
import { strayTags, tagFits } from "../lib/tagBoards";
import { useSavePostVisibility } from "../lib/visibilityQueries";
import { useWorkflow, useWorkflowStatus } from "../lib/workflow";
import { useTaskStaff } from "../lib/workQueries";
import { FieldValues } from "./BoardFields";
import { BotBadge } from "./BotBadge";
import { Captcha, type CaptchaHandle, useCaptcha } from "./Captcha";
import { PropertyRow, SectionTitle } from "./details";
import { EditedLabel } from "./EditHistory";
import { Editor } from "./Editor";
import { FollowButton } from "./FollowButton";
import { Archive, Check, Flag, Lock, More, Pencil, Pin, Plus, Trash } from "./icons";
import { LinkPreviewDialog } from "./LinkPreviewDialog";
import { MergePanel } from "./MergeDialog";
import { DeletePostDialog, MessageDialog } from "./MessageDialog";
import { MoveTagsDialog } from "./MoveTagsDialog";
import { OAuthButtons } from "./OAuthButtons";
import { CardRow } from "./PostCard";
import { PostDevelopment, PostValidation } from "./PostGithub";
import { PostPreviews } from "./PostPreviews";
import { PostProgress } from "./PostProgress";
import { PostTasks } from "./PostTasks";
import { PresenceContext, useOnline, usePresence } from "./Presence";
import { ReportDialog, useCanReport } from "./ReportDialog";
import { RichText } from "./RichText";
import { Select } from "./Select";
import { SettingsText } from "./SettingsText";
import { ScoreRows, TeamNotes, useTriageAccess } from "./TriagePanel";
import {
  Avatar,
  Empty,
  ErrorText,
  LoadError,
  RoleStack,
  ShareButton,
  TagChip,
  VoteButton,
} from "./ui";
import { PostVisibilityPicker, PrivateMarker, privacyLabel } from "./Visibility";
import { WarnDialog } from "./WarnDialog";
import { StatusIcon, StatusName } from "./WorkflowIcon";

interface PostDetailProps {
  id: number;
  onDeleted?: () => void;
}

export function PostDetail({ id, onDeleted }: PostDetailProps) {
  const { data: post, isLoading, error, isFetching, refetch } = usePost(id);
  const { data: me } = useMe();
  const vote = useVote();
  const update = useUpdatePost(id);
  const remove = useDeletePost(id);
  const pin = usePinPost(id);
  const archive = useArchivePost(id);
  const lock = useLockComments(id);
  const [location, navigate] = useLocation();
  const [merging, setMerging] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const [warning, setWarning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const canReport = useCanReport(post?.authorId);
  const canMessage = useCanMessage();
  const presence = usePresence([
    post?.authorId,
    ...(post?.comments ?? []).map((comment) => comment.authorId),
  ]);
  useCommentAnchor(Boolean(post));

  const moved = post !== undefined && post.id !== id;
  useEffect(() => {
    if (moved && post)
      navigate(location.replace(new RegExp(`/${id}$`), `/${post.id}`), { replace: true });
  }, [moved, post, id, location, navigate]);

  if (isLoading) return null;
  if (!post && error && !isGone(error)) {
    return (
      <LoadError title="Couldn't load this post" retrying={isFetching} onRetry={() => refetch()} />
    );
  }
  if (!post) return <Empty title="Post not found" />;

  const canEdit = can(me, "manage_posts");
  const canStatus = can(me, "change_post_status");
  const canDelete = can(me, "delete_posts");
  const canTriage = canEdit || canStatus;
  const messageable = post.authorId != null && post.authorId !== me?.user?.id;
  const warnable = messageable && post.authorKind === "person" && can(me, "warn_users");
  const ownPost = me?.user != null && post.authorId === me.user.id;
  const canEditContent = !me?.user?.suspended && (canEdit || (ownPost && !post.archived));

  return (
    <PresenceContext.Provider value={presence}>
      <article className="@container animate-in">
        <div className="grid gap-x-14 gap-y-8 @2xl:grid-cols-[minmax(0,1fr)_14.5rem] @2xl:grid-rows-[auto_1fr]">
          <div className="flex min-w-0 flex-col gap-6 @2xl:col-start-1 @2xl:row-start-1">
            <header className="flex flex-col gap-3">
              <div className="flex flex-col gap-2 @md:flex-row @md:items-start @md:gap-3">
                <h1 className="min-w-0 flex-1 text-[26px] leading-9 font-semibold tracking-tight wrap-anywhere">
                  {post.title}
                </h1>
                <div className="flex shrink-0 items-center gap-1 @md:pt-1.5">
                  {canEditContent && !editing && (
                    <button
                      type="button"
                      className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
                      aria-label="Edit"
                      title="Edit"
                      onClick={() => setEditing(true)}
                    >
                      <Pencil width={14} height={14} />
                    </button>
                  )}
                  <FollowButton postId={post.id} />
                  <ShareButton url={`${window.location.origin}/post/${post.id}`} />
                  {!canTriage && !canDelete && canReport && (
                    <button
                      type="button"
                      className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
                      aria-label="Report"
                      title="Report"
                      onClick={() => setReporting(true)}
                    >
                      <Flag />
                    </button>
                  )}
                  {(canEdit || canDelete || (canMessage && messageable) || warnable) && (
                    <PostMenu
                      pinned={post.pinned}
                      archived={post.archived}
                      locked={post.commentLock === "staff"}
                      onPin={canEdit ? () => pin.mutate(!post.pinned) : undefined}
                      onArchive={canEdit ? () => archive.mutate(!post.archived) : undefined}
                      onLock={canEdit ? () => lock.mutate(post.commentLock !== "staff") : undefined}
                      onMerge={canEdit ? () => setMerging(true) : undefined}
                      onPreview={canEdit ? () => setPreviewing(true) : undefined}
                      onMessage={canMessage && messageable ? () => setMessaging(true) : undefined}
                      onWarn={warnable ? () => setWarning(true) : undefined}
                      onDelete={canDelete ? () => setDeleting(true) : undefined}
                    />
                  )}
                </div>
              </div>
              {(post.pinned || post.archived || privacyLabel(post)) && (
                <p className="flex flex-wrap items-center gap-1.5">
                  <PrivateMarker post={post} chip />
                  {post.pinned && (
                    <span className="chip gap-1 text-accent-text">
                      <Pin width={12} height={12} />
                      Pinned
                    </span>
                  )}
                  {post.archived && (
                    <span className="chip gap-1 text-muted">
                      <Archive width={12} height={12} />
                      Archived
                    </span>
                  )}
                </p>
              )}
              <ErrorText error={pin.error ?? archive.error ?? lock.error} />
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                <Avatar
                  name={post.authorName}
                  src={post.authorAvatar}
                  size="sm"
                  online={post.authorId != null && presence.has(post.authorId)}
                />
                <AuthorName id={post.authorId} name={post.authorName} className="text-fg" />
                {post.authorKind === "bot" && <BotBadge />}
                <RoleStack roles={post.authorRoles} />
                <span className="text-faint">·</span>
                <span>{timeAgo(post.createdAt)}</span>
                {post.editedAt != null && (
                  <>
                    <span className="text-faint">·</span>
                    <EditedLabel target={{ postId: post.id }} editedAt={post.editedAt} />
                  </>
                )}
                <span className="text-faint">·</span>
                <span>{post.boardName}</span>
              </p>
            </header>

            {editing ? (
              <PostEditForm post={post} needsCaptcha={!canEdit} onDone={() => setEditing(false)} />
            ) : (
              post.body && (
                <div className="text-[15px] leading-7">
                  <RichText html={post.body} />
                </div>
              )
            )}

            <FieldValues fields={post.fields ?? []} />

            <PostTags
              tags={post.tags}
              board={post.board}
              canTriage={canEdit}
              onChange={(tagIds) => update.mutate({ tagIds })}
            />
            <ErrorText error={update.error} />

            {post.shippedIn && (
              <Link
                href={`/changelog/${post.shippedIn.id}`}
                className="chip w-fit text-accent-text hover:bg-accent-soft"
              >
                Shipped in {post.shippedIn.title}
              </Link>
            )}
            {post.plannedIn && (
              <span className="chip w-fit text-muted">
                Planned for {post.plannedIn.title}
                {post.plannedIn.scheduledFor !== null &&
                  `, ${shortDate(post.plannedIn.scheduledFor)}`}
              </span>
            )}

            <PostValidation postId={post.id} />
            {reporting && <ReportDialog postId={post.id} onClose={() => setReporting(false)} />}
            {previewing && (
              <LinkPreviewDialog postId={post.id} onClose={() => setPreviewing(false)} />
            )}
            {messaging && post.authorId != null && (
              <MessageDialog
                userId={post.authorId}
                name={post.authorName}
                post={{ id: post.id, title: post.title }}
                onClose={() => setMessaging(false)}
              />
            )}
            {warning && post.authorId != null && (
              <WarnDialog
                userId={post.authorId}
                name={post.authorName}
                post={{ id: post.id, title: post.title }}
                onClose={() => setWarning(false)}
              />
            )}
            {deleting && (
              <DeletePostDialog
                authorName={post.authorName}
                canExplain={messageable}
                pending={remove.isPending}
                error={remove.error}
                onClose={() => setDeleting(false)}
                onDelete={(reason) =>
                  remove.mutate(reason || undefined, {
                    onSuccess: () => {
                      setDeleting(false);
                      onDeleted?.();
                    },
                  })
                }
              />
            )}

            {merging && (
              <MergePanel
                postId={post.id}
                onClose={() => setMerging(false)}
                onMerged={(targetId) =>
                  navigate(
                    location.startsWith("/admin")
                      ? `/admin/requests/${targetId}${window.location.search}`
                      : `/post/${targetId}`,
                  )
                }
              />
            )}
          </div>

          <aside className="flex flex-col gap-6 @2xl:sticky @2xl:top-20 @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1 @2xl:self-start">
            {canTriage ? (
              <Properties
                post={post}
                canEdit={canEdit}
                canStatus={canStatus}
                onVote={() => vote.mutate(post.id)}
              />
            ) : (
              <>
                <VoteButton
                  postId={post.id}
                  count={post.voteCount}
                  voted={post.voted}
                  onClick={() => vote.mutate(post.id)}
                />
                <StatusRoad current={post.status} />
              </>
            )}
          </aside>

          <div
            key={post.id}
            className="flex min-w-0 flex-col gap-10 @2xl:col-start-1 @2xl:row-start-2"
          >
            <div className={can(me, "dashboard") ? "flex flex-col gap-3" : "contents"}>
              <PostProgress postId={post.id} />
              <PostDevelopment
                postId={post.id}
                status={post.status}
                canTriage={canEdit && can(me, "view_development")}
                canShip={canStatus}
              />
              <PostPreviews postId={post.id} canTriage={canEdit && can(me, "view_previews")} />
              {can(me, "dashboard") && can(me, "view_tasks") && (
                <PostTasks postId={post.id} title={post.title} />
              )}
              {can(me, "dashboard") && can(me, "view_team_notes") && <TeamNotes post={post} />}
            </div>
            <Discussion
              postId={id}
              status={post.status}
              comments={post.comments}
              history={post.history ?? []}
              lock={post.commentLock}
            />
          </div>
        </div>
      </article>
    </PresenceContext.Provider>
  );
}

type StatusStop = {
  id: number;
  status: Status;
  actorName: string;
  actorAvatar: string | null;
  createdAt: number;
};

type PostData = NonNullable<ReturnType<typeof usePost>["data"]>;

function PostEditForm({
  post,
  needsCaptcha,
  onDone,
}: {
  post: PostData;
  needsCaptcha: boolean;
  onDone: () => void;
}) {
  const update = useUpdatePost(post.id);
  const captchaRef = useRef<CaptchaHandle>(null);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const { enabled } = useCaptcha("posts");
  const captchaEnabled = needsCaptcha && enabled;

  function submit(e: FormEvent) {
    e.preventDefault();
    update.mutate(
      {
        title: title.trim(),
        body,
        captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined,
      },
      {
        onSuccess: onDone,
        onError: () => {
          captchaRef.current?.reset();
          setCaptchaToken(null);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label="Edit suggestion">
      <input
        className="input text-[15px] font-medium"
        aria-label="Title"
        value={title}
        maxLength={LIMITS.title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      <Editor value={body} onChange={setBody} maxLength={LIMITS.body} mentions />
      {captchaEnabled && <Captcha ref={captchaRef} action="posts" onVerify={setCaptchaToken} />}
      <ErrorText error={update.error} />
      <div className="flex items-center justify-end gap-2">
        <button type="button" className="btn-quiet h-8 px-3" onClick={onDone}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary h-8 px-3"
          disabled={update.isPending || !title.trim() || (captchaEnabled && !captchaToken)}
        >
          Save
        </button>
      </div>
    </form>
  );
}

const noAvatar = (
  <span className="size-5 shrink-0 rounded-full border border-dashed border-faint/60" />
);

function Properties({
  post,
  canEdit,
  canStatus,
  onVote,
}: {
  post: PostData;
  canEdit: boolean;
  canStatus: boolean;
  onVote: () => void;
}) {
  const update = useUpdatePost(post.id);
  const { data: me } = useMe();
  const { data: boards = [] } = useBoards();
  const { data: tags = [] } = useTags(canEdit);
  const tagIds = post.tags.map((tag) => tag.id);
  const [movingTo, setMovingTo] = useState<{ id: number; slug: string; name: string } | null>(null);
  const { statuses, privateStatuses } = useWorkflow();
  const { scoring } = useTriageAccess(post);
  const mode = me?.assignmentMode ?? "off";
  const { data: assignable = [] } = useTaskStaff(mode !== "off");
  const assignee = post.assignee;
  const staff =
    assignee && !assignable.some((person) => person.id === assignee.id)
      ? [...assignable, assignee]
      : assignable;

  return (
    <div className="flex flex-col">
      <PropertyRow label="Votes">
        <span className="px-3">
          <VoteButton
            compact
            postId={post.id}
            count={post.voteCount}
            voted={post.voted}
            onClick={onVote}
          />
        </span>
      </PropertyRow>
      <PropertyRow label="Status">
        <Select
          quiet
          label="Status"
          disabled={!canStatus}
          value={post.status}
          options={statuses.map((item) => ({
            value: item.id,
            label: item.name,
            icon: <StatusIcon status={item.id} />,
          }))}
          onChange={(status) => update.mutate({ status })}
        />
      </PropertyRow>
      {privateStatuses.length > 0 && (
        <PropertyRow label="Private status">
          <Select
            quiet
            label="Private status"
            disabled={!canStatus}
            value={post.privateStatus ?? ""}
            options={[
              { value: "", label: "None" },
              ...privateStatuses.map((item) => ({
                value: item.id,
                label: item.name,
                icon: <StatusIcon status={item.id} />,
              })),
            ]}
            onChange={(value) => update.mutate({ privateStatus: value || null })}
          />
        </PropertyRow>
      )}
      {canEdit && <VisibilityRow post={post} />}
      {boards.length > 1 && (
        <PropertyRow label="Board">
          <Select
            quiet
            label="Board"
            disabled={!canEdit}
            value={post.board}
            options={boards.map((item) => ({ value: item.slug, label: item.name }))}
            onChange={(slug) => {
              const board = boards.find((item) => item.slug === slug);
              if (!board || slug === post.board) return;
              if (strayTags(tagIds, tags, board.id).length) setMovingTo(board);
              else update.mutate({ board: slug });
            }}
          />
        </PropertyRow>
      )}
      {movingTo && (
        <MoveTagsDialog
          stray={strayTags(tagIds, tags, movingTo.id)}
          tags={tags}
          board={movingTo}
          action="Move"
          onClose={() => setMovingTo(null)}
          onConfirm={(change) => {
            update.mutate({ board: movingTo.slug, tagIds: change(tagIds) });
            setMovingTo(null);
          }}
        />
      )}
      {mode !== "off" && (
        <PropertyRow label="Assignee">
          <Select
            quiet
            label="Assignee"
            disabled={!canStatus}
            value={post.assignee ? String(post.assignee.id) : "0"}
            options={[
              { value: "0", label: "Unassigned", icon: noAvatar },
              ...staff.map((person) => ({
                value: String(person.id),
                label: person.name,
                icon: <Avatar name={person.name} src={person.avatarUrl} size="sm" />,
              })),
            ]}
            onChange={(value) =>
              update.mutate({ assigneeId: value === "0" ? null : Number(value) })
            }
          />
        </PropertyRow>
      )}
      <CardRow postId={post.id} />
      {scoring && canEdit && <ScoreRows post={post} />}
      <ErrorText error={update.error} />
    </div>
  );
}

function VisibilityRow({ post }: { post: PostData }) {
  const save = useSavePostVisibility(post.id);
  const saved = {
    visibility: post.visibility,
    roleIds: post.visibleRoles.map((role) => role.id),
  };
  const [draft, setDraft] = useState(saved);
  const key = `${post.visibility}:${saved.roleIds.join(",")}`;
  useEffect(() => {
    setDraft({ visibility: post.visibility, roleIds: post.visibleRoles.map((role) => role.id) });
  }, [key]);
  const changed =
    draft.visibility !== saved.visibility ||
    draft.roleIds.slice().sort().join(",") !== saved.roleIds.slice().sort().join(",");

  function apply(next: typeof draft) {
    setDraft(next);
    if (next.visibility !== "roles") save.mutate(next);
  }

  return (
    <PropertyRow label="Visible to">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <PostVisibilityPicker
          quiet
          visibility={draft.visibility}
          roleIds={draft.roleIds}
          onChange={apply}
        />
        {draft.visibility === "roles" && changed && (
          <div className="flex items-center gap-2 px-3">
            <button
              type="button"
              className="btn-primary"
              disabled={save.isPending || draft.roleIds.length === 0}
              onClick={() => save.mutate(draft)}
            >
              Save
            </button>
            <button type="button" className="btn-quiet" onClick={() => setDraft(saved)}>
              Cancel
            </button>
          </div>
        )}
        <ErrorText error={save.error} />
      </div>
    </PropertyRow>
  );
}

export function AuthorName({
  id,
  name,
  className = "",
}: {
  id: number | null | undefined;
  name: string;
  className?: string;
}) {
  if (!id) return <span className={className}>{name}</span>;
  return (
    <Link href={`/profile/${id}`} className={`${className} hover:underline`}>
      {name}
    </Link>
  );
}

function PostMenu({
  pinned,
  archived,
  locked,
  onPin,
  onArchive,
  onLock,
  onMerge,
  onPreview,
  onMessage,
  onWarn,
  onDelete,
}: {
  pinned: boolean;
  archived: boolean;
  locked: boolean;
  onPin?: () => void;
  onArchive?: () => void;
  onLock?: () => void;
  onMerge?: () => void;
  onPreview?: () => void;
  onMessage?: () => void;
  onWarn?: () => void;
  onDelete?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
        aria-label="More actions"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <More />
      </button>
      {open && (
        <div role="menu" className="menu absolute right-0 z-30 mt-1.5 w-44">
          {onPin && (
            <button
              type="button"
              role="menuitem"
              className="menu-item gap-2"
              onClick={() => {
                setOpen(false);
                onPin();
              }}
            >
              <Pin width={14} height={14} />
              {pinned ? "Unpin" : "Pin to board"}
            </button>
          )}
          {onArchive && (
            <button
              type="button"
              role="menuitem"
              className="menu-item gap-2"
              onClick={() => {
                setOpen(false);
                onArchive();
              }}
            >
              <Archive width={14} height={14} />
              {archived ? "Unarchive" : "Archive"}
            </button>
          )}
          {onLock && (
            <button
              type="button"
              role="menuitem"
              className="menu-item gap-2"
              onClick={() => {
                setOpen(false);
                onLock();
              }}
            >
              <Lock width={14} height={14} />
              {locked ? "Unlock comments" : "Lock comments"}
            </button>
          )}
          {onPreview && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onPreview();
              }}
            >
              Link preview…
            </button>
          )}
          {onMerge && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onMerge();
              }}
            >
              Merge into…
            </button>
          )}
          {onMessage && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onMessage();
              }}
            >
              Message author
            </button>
          )}
          {onWarn && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onWarn();
              }}
            >
              Warn author
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              role="menuitem"
              className="menu-item gap-2 text-rose-500"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              <Trash width={14} height={14} />
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function StatusRoad({ current }: { current: Status }) {
  const { statuses } = useWorkflow();
  const category = useWorkflowStatus(current).category;
  const stops = statuses
    .filter((item) =>
      category === "closed" ? item.category !== "complete" : item.category !== "closed",
    )
    .map((item) => item.id);
  const found = stops.indexOf(current);
  const currentIndex = found === -1 ? 0 : found;

  return (
    <ol className="flex flex-col" aria-label="Status">
      {stops.map((status, i) => {
        const reached = i <= currentIndex;
        const active = status === current;
        const last = i === stops.length - 1;
        return (
          <li key={status} className="relative flex gap-2.5 pb-5 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className={`absolute top-5 bottom-0 left-2.25 w-0.5 bg-[repeating-linear-gradient(180deg,currentColor_0_4px,transparent_4px_9px)] ${
                  i < currentIndex ? "text-fg/30" : "text-faint/40"
                }`}
              />
            )}
            <div className="relative z-10 flex size-5 shrink-0 items-center justify-center bg-bg">
              <StopHeart status={status} active={active} reached={reached} />
            </div>
            <p
              className={`min-w-0 pt-px text-[11px] leading-4 font-medium ${
                active ? "text-fg" : reached ? "text-muted" : "text-faint"
              }`}
            >
              <StatusName status={status} />
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function StopHeart({
  status,
  active,
  reached,
}: {
  status: Status;
  active: boolean;
  reached: boolean;
}) {
  return (
    <span className={`${active ? "animate-stop" : ""} ${!reached ? "opacity-40" : ""}`}>
      <StatusIcon status={status} filled={active || reached} />
    </span>
  );
}

function byTime(a: Comment, b: Comment) {
  return Number(a.createdAt) - Number(b.createdAt) || a.id - b.id;
}

type FeedItem =
  | { kind: "event"; at: number; key: string; stop: StatusStop }
  | { kind: "comment"; at: number; key: string; comment: Comment };

function Discussion({
  postId,
  status,
  comments,
  history,
  lock,
}: {
  postId: number;
  status: string;
  comments: Comment[];
  history: StatusStop[];
  lock: PostData["commentLock"];
}) {
  const { data: me } = useMe();
  const [reply, setReply] = useState<{ id: number; name: string } | null>(null);
  const pinned = comments.find((comment) => comment.pinned);
  const canComment = !lock || can(me, "manage_posts");

  const feed: FeedItem[] = [
    ...history
      .filter((item, i) => !(i === 0 && item.status === "open"))
      .map((stop) => ({
        kind: "event" as const,
        at: Number(stop.createdAt),
        key: `event-${stop.id}`,
        stop,
      })),
    ...comments
      .filter((comment) => comment.parentId == null)
      .sort(byTime)
      .map((comment) => ({
        kind: "comment" as const,
        at: Number(comment.createdAt),
        key: `comment-${comment.id}`,
        comment,
      })),
  ].sort((a, b) => a.at - b.at);

  return (
    <section className="flex flex-col gap-5">
      <SectionTitle title="Activity" count={comments.length > 0 ? comments.length : undefined} />

      {pinned && <PinnedComment comment={pinned} />}

      {feed.length === 0 && (
        <p className="text-[13px] text-faint">
          {canComment ? "No comments yet. Start the thread." : "No comments."}
        </p>
      )}

      <ul className="flex flex-col gap-5">
        {feed.map((item) =>
          item.kind === "event" ? (
            <StatusEvent key={item.key} stop={item.stop} />
          ) : (
            <CommentNode
              key={item.key}
              comment={item.comment}
              depth={0}
              comments={comments}
              postId={postId}
              reply={reply}
              onReply={canComment ? setReply : undefined}
            />
          ),
        )}
      </ul>

      {lock && (
        <p className="flex items-center gap-1.5 text-[13px] text-muted">
          <Lock width={13} height={13} className="shrink-0" />
          {canComment
            ? "Comments are locked. Only staff who can edit posts can comment."
            : "Comments are locked."}
        </p>
      )}
      {canComment && <CommentForm postId={postId} status={status} />}
    </section>
  );
}

function PinnedComment({ comment }: { comment: Comment }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl bg-accent-soft px-4 py-3.5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1 font-medium text-accent-text">
          <Pin width={12} height={12} />
          Pinned
        </span>
        <span>{comment.authorName}</span>
        <a href={`#comment-${comment.id}`} className="hover:text-fg hover:underline">
          See it in the thread
        </a>
      </p>
      <div className="text-[14px] leading-6">
        <RichText html={comment.body} />
      </div>
    </div>
  );
}

function StatusEvent({ stop }: { stop: StatusStop }) {
  return (
    <li className="flex items-center gap-3 text-[13px] text-muted">
      <span className="flex size-6 shrink-0 items-center justify-center">
        <StatusIcon status={stop.status} />
      </span>
      <p className="min-w-0 leading-5">
        <span className="font-medium text-fg">{stop.actorName}</span>
        {" moved this to "}
        <span className="font-medium text-fg">
          <StatusName status={stop.status} />
        </span>
        <span className="ml-2 text-faint">{timeAgo(stop.createdAt)}</span>
      </p>
    </li>
  );
}

function CommentNode({
  comment,
  depth,
  comments,
  postId,
  reply,
  onReply,
}: {
  comment: Comment;
  depth: number;
  comments: Comment[];
  postId: number;
  reply: { id: number; name: string } | null;
  onReply?: (reply: { id: number; name: string } | null) => void;
}) {
  const replies = comments.filter((item) => item.parentId === comment.id).sort(byTime);
  const open = reply?.id === comment.id;

  return (
    <li className="flex flex-col gap-4">
      <CommentItem
        postId={postId}
        comment={comment}
        hasReplies={replies.length > 0}
        active={open}
        onReply={
          onReply && (() => onReply(open ? null : { id: comment.id, name: comment.authorName }))
        }
      />
      {open && reply && onReply && (
        <div className={depth < 3 ? "pl-9" : ""}>
          <CommentForm
            postId={postId}
            parentId={comment.id}
            placeholder={`Reply to ${reply.name}`}
            submitLabel="Reply"
            autoFocus
            onCancel={() => onReply(null)}
          />
        </div>
      )}
      {replies.length > 0 && (
        <ul className={`flex flex-col gap-4 ${depth < 3 ? "pl-9" : ""}`}>
          {replies.map((item) => (
            <CommentNode
              key={item.id}
              comment={item}
              depth={depth + 1}
              comments={comments}
              postId={postId}
              reply={reply}
              onReply={onReply}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function CommentItem({
  postId,
  comment,
  hasReplies,
  active,
  onReply,
}: {
  postId: number;
  comment: Comment;
  hasReplies: boolean;
  active: boolean;
  onReply?: () => void;
}) {
  const { data: me } = useMe();
  const remove = useDeleteComment(postId);
  const pin = usePinComment(postId);
  const canDelete = can(me, "delete_posts") && !me?.user?.suspended;
  const canReport = useCanReport(comment.authorId) && !can(me, "delete_posts");
  const editor = can(me, "manage_posts");
  const canEditComment =
    !me?.user?.suspended && (editor || (me?.user != null && comment.authorId === me.user.id));
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const online = useOnline(comment.authorId);

  return (
    <div id={`comment-${comment.id}`} className="group flex scroll-mt-24 gap-3 rounded-xl">
      <Avatar
        name={comment.authorName}
        src={comment.authorAvatar}
        team={comment.isTeam}
        size="md"
        online={online}
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-6">
          <AuthorName
            id={comment.authorId}
            name={comment.authorName}
            className="text-[13px] font-medium"
          />
          {comment.authorKind === "bot" && <BotBadge />}
          <RoleStack roles={comment.authorRoles} />
          <span className="text-[12px] text-faint">{timeAgo(comment.createdAt)}</span>
          {comment.editedAt != null && (
            <span className="text-[12px]">
              <EditedLabel target={{ postId, commentId: comment.id }} editedAt={comment.editedAt} />
            </span>
          )}
        </p>
        {editing ? (
          <CommentEditForm
            postId={postId}
            comment={comment}
            needsCaptcha={!editor}
            onDone={() => setEditing(false)}
          />
        ) : (
          <div className="text-[14px] leading-6">
            <RichText html={comment.body} />
          </div>
        )}
        <div className="mt-1 flex items-center gap-1 text-[12px]">
          {onReply && <CommentAction active={active} onClick={onReply} label="Reply" />}
          {editor && (
            <CommentAction
              disabled={pin.isPending}
              label={comment.pinned ? "Unpin" : "Pin"}
              onClick={() => pin.mutate({ id: comment.id, pinned: !comment.pinned })}
            />
          )}
          {canEditComment && !editing && (
            <CommentAction label="Edit" onClick={() => setEditing(true)} />
          )}
          {canReport && <CommentAction label="Report" onClick={() => setReporting(true)} />}
          {canDelete && (
            <CommentAction
              danger
              disabled={remove.isPending}
              label="Delete"
              onClick={() => {
                const message = hasReplies
                  ? "Delete this comment and its replies?"
                  : "Delete this comment?";
                if (confirm(message)) remove.mutate(comment.id);
              }}
            />
          )}
        </div>
        <ErrorText error={remove.error ?? pin.error} />
        {reporting && (
          <ReportDialog
            postId={postId}
            commentId={comment.id}
            onClose={() => setReporting(false)}
          />
        )}
      </div>
    </div>
  );
}

function CommentEditForm({
  postId,
  comment,
  needsCaptcha,
  onDone,
}: {
  postId: number;
  comment: Comment;
  needsCaptcha: boolean;
  onDone: () => void;
}) {
  const edit = useEditComment(postId);
  const captchaRef = useRef<CaptchaHandle>(null);
  const [body, setBody] = useState(comment.body);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const { enabled } = useCaptcha("comments");
  const captchaEnabled = needsCaptcha && enabled;

  function submit(e: FormEvent) {
    e.preventDefault();
    edit.mutate(
      {
        commentId: comment.id,
        body,
        captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined,
      },
      {
        onSuccess: onDone,
        onError: () => {
          captchaRef.current?.reset();
          setCaptchaToken(null);
        },
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Edit comment"
      className="mt-1 rounded-2xl bg-hover/60 px-3 pt-2.5 pb-2 transition-colors focus-within:bg-hover"
    >
      <Editor
        value={body}
        onChange={setBody}
        placeholder="Write a comment…"
        maxLength={LIMITS.comment}
        mentions
        people
        excludeId={postId}
        autoFocus
      />
      {captchaEnabled && (
        <Captcha ref={captchaRef} action="comments" className="mt-2" onVerify={setCaptchaToken} />
      )}
      {edit.error && (
        <div className="mt-2">
          <ErrorText error={edit.error} />
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <div className="flex-1" />
        <button type="button" className="btn-quiet h-7 px-2.5" onClick={onDone}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary h-7 px-2.5"
          disabled={edit.isPending || isEmptyHtml(body) || (captchaEnabled && !captchaToken)}
        >
          Save
        </button>
      </div>
    </form>
  );
}

function CommentAction({
  label,
  active = false,
  danger = false,
  disabled = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={label === "Reply" ? active : undefined}
      disabled={disabled}
      className={`-mx-0.5 rounded-full px-2 py-0.5 font-medium transition-colors ${
        active
          ? "bg-accent-soft text-accent-text"
          : danger
            ? "text-faint hover:bg-rose-500/10 hover:text-rose-500"
            : "text-faint hover:bg-hover hover:text-fg"
      }`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function PostTags({
  tags,
  board,
  canTriage,
  onChange,
}: {
  tags: { id: number; name: string; color: string }[];
  board: string;
  canTriage: boolean;
  onChange: (tagIds: number[]) => void;
}) {
  const { data: everyTag = [] } = useTags(canTriage);
  const { data: boards = [] } = useBoards();
  const boardId = boards.find((item) => item.slug === board)?.id;
  const allTags = everyTag.filter(
    (tag) => tagFits(tag, boardId) || tags.some((item) => item.id === tag.id),
  );
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (tags.length === 0 && !canTriage) return null;

  function toggle(tagId: number) {
    const ids = tags.map((tag) => tag.id);
    onChange(ids.includes(tagId) ? ids.filter((id) => id !== tagId) : [...ids, tagId]);
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <TagChip key={tag.id} name={tag.name} color={tag.color} />
      ))}
      {canTriage && (
        <div className="relative" ref={ref}>
          <button
            type="button"
            className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-faint transition-colors hover:bg-hover hover:text-fg"
            aria-expanded={open}
            aria-haspopup="menu"
            onClick={() => setOpen((value) => !value)}
          >
            <Plus width={11} height={11} />
            {tags.length === 0 ? "Add tag" : "Tag"}
          </button>
          {open && (
            <div role="menu" className="menu absolute top-full left-0 z-30 mt-1.5 w-52">
              {allTags.length === 0 ? (
                <p className="px-3 py-2.5 text-[12px] leading-5 text-muted">
                  <SettingsText text="No tags yet. Add them in Settings, Tags." />
                </p>
              ) : (
                allTags.map((tag) => {
                  const selected = tags.some((item) => item.id === tag.id);
                  const full = tags.length >= 8 && !selected;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={selected}
                      disabled={full}
                      className="menu-item gap-2 disabled:opacity-40"
                      onClick={() => toggle(tag.id)}
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ background: tagColorHex(tag.color) }}
                      />
                      <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                      {selected && <Check width={12} height={12} />}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CommentForm({
  postId,
  parentId,
  status,
  placeholder = "Write a comment…  @ someone, or # a suggestion",
  submitLabel = "Comment",
  autoFocus = false,
  onCancel,
}: {
  postId: number;
  parentId?: number;
  status?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  onCancel?: () => void;
}) {
  const { data: me } = useMe();
  const { data: methods } = useAuthMethods();
  const add = useAddComment(postId);
  const { statuses } = useWorkflow();
  const [moveTo, setMoveTo] = useState(status ?? "");
  const formRef = useRef<HTMLFormElement>(null);
  const captchaRef = useRef<CaptchaHandle>(null);
  const [body, setBody] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [name, setName] = useState(getSavedName);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const { enabled: captchaEnabled } = useCaptcha("comments");
  const draft = useDraft<string>({
    key: parentId ? `comment:${postId}:${parentId}` : `comment:${postId}`,
    value: body,
    isEmpty: (value) => typeof value !== "string" || isEmptyHtml(value),
    restore: (value) => {
      setBody(value);
      setEditorKey((n) => n + 1);
    },
  });

  function discardDraft() {
    draft.clear();
    setBody("");
  }
  const user = me?.user;
  const identity = me?.identity;
  const guest = !user && !identity;
  const allowGuest = me?.allowGuestFeedback !== false;
  const mustSignIn = guest && !allowGuest;
  const suspended = Boolean(user?.suspended);
  const canMove = status !== undefined && !suspended && can(me, "change_post_status");
  const moving = canMove && moveTo !== "" && moveTo !== status;

  useEffect(() => {
    setMoveTo(status ?? "");
  }, [status]);

  useEffect(() => {
    if (autoFocus) formRef.current?.scrollIntoView({ block: "nearest" });
  }, [autoFocus]);

  function resetCaptcha() {
    captchaRef.current?.reset();
    setCaptchaToken(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const author = guest ? name.trim() : undefined;
    if (author) saveName(author);
    add.mutate(
      {
        body,
        name: author,
        parentId,
        status: moving ? moveTo : undefined,
        captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined,
      },
      {
        onSuccess: () => {
          draft.clear();
          setBody("");
          resetCaptcha();
          onCancel?.();
        },
        onError: resetCaptcha,
      },
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      className="rounded-2xl bg-hover/60 px-3 pt-2.5 pb-2 transition-colors focus-within:bg-hover"
    >
      {draft.restored && (
        <p className="mb-1 flex items-center gap-2 text-[12px] text-muted">
          Draft restored
          <button
            type="button"
            className="font-medium text-accent-text hover:underline"
            onClick={discardDraft}
          >
            Discard
          </button>
        </p>
      )}
      <Editor
        key={editorKey}
        value={body}
        onChange={setBody}
        placeholder={placeholder}
        maxLength={LIMITS.comment}
        mentions
        people
        excludeId={postId}
        autoFocus={autoFocus}
      />
      {mustSignIn && (
        <div className="mt-2 flex flex-col gap-2">
          {methods?.providers.length ? (
            <OAuthButtons next="board" />
          ) : (
            <p className="text-[12px] text-muted">Sign in is required to comment.</p>
          )}
        </div>
      )}
      {captchaEnabled && !mustSignIn && (
        <Captcha ref={captchaRef} action="comments" className="mt-2" onVerify={setCaptchaToken} />
      )}
      {add.error && (
        <div className="mt-2">
          <ErrorText error={add.error} />
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        {guest && allowGuest && (
          <input
            className="input max-w-36"
            placeholder="Your name"
            aria-label="Your name"
            value={name}
            maxLength={LIMITS.name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        )}
        {(user || identity) && (
          <span className="inline-flex min-w-0 items-center gap-1.5 px-1 text-[13px] text-muted">
            <Avatar name={user?.name ?? identity?.name ?? ""} src={user?.avatarUrl} size="xs" />
            <span className="truncate">{user?.name ?? identity?.name}</span>
          </span>
        )}
        <div className="flex-1" />
        {canMove && statuses.length > 0 && (
          <div className="min-w-0 shrink">
            <Select
              quiet
              label="Status after commenting"
              value={moveTo}
              disabled={add.isPending}
              options={statuses.map((item) => ({
                value: item.id,
                label: item.name,
                icon: <StatusIcon status={item.id} />,
              }))}
              onChange={setMoveTo}
            />
          </div>
        )}
        {suspended && <p className="text-xs text-rose-500">Your account has been suspended.</p>}
        {onCancel && (
          <button type="button" className="btn-quiet h-7 px-2.5" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary h-7 px-2.5"
          disabled={
            add.isPending || !body || mustSignIn || suspended || (captchaEnabled && !captchaToken)
          }
        >
          {moving ? "Comment and move" : submitLabel}
        </button>
      </div>
    </form>
  );
}
