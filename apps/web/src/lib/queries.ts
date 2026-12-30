import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  ApiKeyExpiry,
  AssignmentMode,
  AuthProviderId,
  CaptchaProvider,
  ChangelogPublicationStatus,
  ChangelogReaction,
  ChangelogSection,
  Permission,
  PostVisibility,
  PriorityLevel,
  Sort,
  Status,
  TagColor,
  WebhookEvent,
} from "@usercue/shared";
import { SIMILAR_MIN_LENGTH, VOTE_LIMIT_CODE } from "@usercue/shared";
import { useToast } from "../components/ui";
import { applyAccent } from "./accent";
import {
  ApiError,
  type AuthProvider,
  api,
  apiKeys,
  type BoardFormInput,
  type Post,
  type PostDetail,
  unwrap,
} from "./api";
import { updateEach } from "./bulkPosts";
import { clearAllDrafts } from "./drafts";
import { type CachedRows, mapRows, usePagedList } from "./pagination";
import { withStepUp } from "./stepUp";

export type { AuthProvider };

export interface PostFilters {
  overview?: "wanted" | "assigned";
  board?: string;
  status?: Status;
  category?: "open" | "planned" | "in_progress" | "complete" | "closed";
  sort?: Sort;
  q?: string;
  tag?: string;
  tagMode?: "any" | "all";
  assignee?: string;
  author?: string;
  createdAfter?: string;
  createdBefore?: string;
  minVotes?: string;
  archived?: "include" | "only";
  privateStatus?: string;
  visibility?: "public" | "private";
  limit?: string;
}

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => unwrap(api.auth.me.$get()),
    staleTime: 60_000,
    retry: 2,
  });

export const useApiKeys = () =>
  useQuery({
    queryKey: ["api-keys"],
    queryFn: apiKeys.list,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      name: string;
      permissions: Permission[];
      expiry: ApiKeyExpiry;
      allowedIps: string[];
    }) => withStepUp(() => apiKeys.create(body)),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export function useUpdateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      permissions?: Permission[];
      expiry?: ApiKeyExpiry;
      allowedIps?: string[];
    }) => withStepUp(() => apiKeys.update(id, body)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export function useRegenerateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => withStepUp(() => apiKeys.regenerate(id)),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: apiKeys.revoke,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export function can(
  me: { user: { permissions: Permission[] } | null } | undefined,
  permission: Permission,
) {
  return Boolean(me?.user?.permissions.includes(permission));
}

export const useBoards = () =>
  useQuery({
    queryKey: ["boards"],
    queryFn: () => unwrap(api.boards.$get()),
    staleTime: 5 * 60_000,
  });

export const usePosts = (filters: PostFilters, enabled = true) =>
  useQuery({
    queryKey: ["posts", filters],
    queryFn: () => unwrap(api.posts.$get({ query: filters })),
    placeholderData: keepPreviousData,
    enabled,
  });

export const usePostPages = (filters: PostFilters, enabled = true) =>
  usePagedList(
    ["posts", "pages", filters],
    (page) => unwrap(api.posts.$get({ query: { ...filters, ...page } })),
    enabled,
  );

export const useCounts = (board?: string, enabled = true) =>
  useQuery({
    queryKey: ["counts", board],
    queryFn: () => unwrap(api.posts.counts.$get({ query: { board } })),
    enabled,
  });

export const usePostAuthors = (board?: string) =>
  useQuery({
    queryKey: ["post-authors", board],
    queryFn: () => unwrap(api.posts.authors.$get({ query: { board } })),
    staleTime: 5 * 60_000,
  });

export const usePost = (id: number | undefined) =>
  useQuery({
    queryKey: ["post", id],
    queryFn: () => unwrap(api.posts[":id"].$get({ param: { id: String(id) } })),
    enabled: id !== undefined,
  });

function useInvalidatePosts() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      ["posts", "post", "counts", "post-authors"].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export function useCreatePost() {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (body: {
      board: string;
      title?: string;
      body: string;
      fields?: Record<string, string | number | boolean | null>;
      name?: string;
      tagIds?: number[];
      captchaToken?: string;
      acceptedRuleIds?: number[];
      visibility?: PostVisibility;
      roleIds?: number[];
    }) => unwrap(api.posts.$post({ json: body })) as Promise<Pick<Post, "id">>,
    onSuccess: invalidate,
  });
}

export const voteErrorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Your vote didn't save. Check your connection and try again.";

export function useVote() {
  const qc = useQueryClient();
  const notify = useToast();

  const toggle = <T extends Pick<Post, "id" | "voted" | "voteCount">>(id: number, post: T): T =>
    post.id === id
      ? { ...post, voted: !post.voted, voteCount: post.voteCount + (post.voted ? -1 : 1) }
      : post;

  return useMutation({
    mutationFn: (id: number) => unwrap(api.posts[":id"].vote.$post({ param: { id: String(id) } })),
    onMutate: (id) => {
      qc.setQueriesData<CachedRows<Post>>({ queryKey: ["posts"] }, (old) =>
        mapRows(old, (p) => toggle(id, p)),
      );
      qc.setQueryData<PostDetail>(["post", id], (old) => old && toggle(id, old));
    },
    onError: (error) => notify({ message: voteErrorMessage(error), tone: "error" }),
    onSettled: (_data, error) => {
      qc.invalidateQueries({ queryKey: ["posts"] });
      qc.invalidateQueries({ queryKey: ["post"] });
      qc.invalidateQueries({ queryKey: ["voters"] });
      if (voteBudgetMayChange(qc.getQueryData<VoteBudget>(["vote-budget"]), error)) {
        qc.invalidateQueries({ queryKey: ["vote-budget"] });
      }
    },
  });
}

interface VoteBudget {
  limit: number;
  used: number;
}

export const voteBudgetStaleTime = (budget: VoteBudget | undefined) =>
  budget?.limit === 0 ? 5 * 60_000 : 30_000;

export const voteBudgetMayChange = (budget: VoteBudget | undefined, error: unknown) =>
  budget?.limit !== 0 || (error instanceof ApiError && error.code === VOTE_LIMIT_CODE);

export const useVoteBudget = () =>
  useQuery({
    queryKey: ["vote-budget"],
    queryFn: () => unwrap(api.posts.budget.$get()),
    staleTime: (query) => voteBudgetStaleTime(query.state.data),
  });

export const useSimilarPosts = (text: string) =>
  useQuery({
    queryKey: ["similar", text],
    queryFn: () => unwrap(api.posts.similar.$get({ query: { q: text } })),
    enabled: text.length >= SIMILAR_MIN_LENGTH,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

export const usePostTriage = (id: number, enabled: boolean) =>
  useQuery({
    queryKey: ["triage", id],
    queryFn: () => unwrap(api.posts[":id"].triage.$get({ param: { id: String(id) } })),
    enabled,
  });

export function useAddNote(postId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(api.posts[":id"].notes.$post({ param: { id: String(postId) }, json: { body } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["triage", postId] }),
  });
}

export function useDeleteNote(postId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: number) =>
      unwrap(
        api.posts[":id"].notes[":noteId"].$delete({
          param: { id: String(postId), noteId: String(noteId) },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["triage", postId] }),
  });
}

export function useMergeHistory(postId: number) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["post", postId, "merge-history"],
    enabled: can(me, "dashboard") && can(me, "manage_posts"),
    queryFn: () =>
      unwrap(api.posts[":id"]["merge-history"].$get({ param: { id: String(postId) } })),
  });
}

export function useMergePost(postId: number) {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (json: { targetId: number; approved?: string[]; tagIds?: number[] }) =>
      withStepUp(async () => {
        const response = await api.posts[":id"].merge.$post({
          param: { id: String(postId) },
          json,
        });
        if (response.status === 409) return response.json();
        return unwrap(Promise.resolve(response));
      }),
    onSuccess: (result) => {
      if ("targetId" in result) return invalidate();
    },
  });
}

export const useSavedViews = (enabled = true) =>
  useQuery({
    queryKey: ["views"],
    queryFn: () => unwrap(api.views.$get()),
    enabled,
  });

export function useSaveView() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { name: string; query: string }) => unwrap(api.views.$post({ json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["views"] }),
  });
}

export function useDeleteView() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => unwrap(api.views[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["views"] }),
  });
}

export function useAiSummary() {
  return useMutation({
    mutationFn: (postId: number) => unwrap(api.ai.summary.$post({ json: { postId } })),
  });
}

export function useAiTags() {
  return useMutation({
    mutationFn: (postId: number) => unwrap(api.ai.tags.$post({ json: { postId } })),
  });
}

export function useAiChangelog() {
  return useMutation({
    mutationFn: (postIds: number[]) => unwrap(api.ai.changelog.$post({ json: { postIds } })),
  });
}

export const useWebhooks = () =>
  useQuery({
    queryKey: ["webhooks"],
    queryFn: () => unwrap(api.integrations.webhooks.$get()),
  });

export function useCreateWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { name: string; url: string; events: WebhookEvent[] }) =>
      unwrap(api.integrations.webhooks.$post({ json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}

export function useUpdateWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...json
    }: {
      id: number;
      name?: string;
      url?: string;
      events?: WebhookEvent[];
      enabled?: boolean;
    }) => unwrap(api.integrations.webhooks[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}

export function useDeleteWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.integrations.webhooks[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}

export function useTestWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.integrations.webhooks[":id"].test.$post({ param: { id: String(id) } })),
    onSettled: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}

export type ImportPostRow = {
  title: string;
  body: string;
  status: string;
  board: string;
  authorName: string;
  authorEmail: string;
  votes: number;
  createdAt: number | null;
  tags: string[];
  fields?: Record<string, string>;
};

export function useImportPosts() {
  return useMutation({
    mutationFn: (json: {
      rows: ImportPostRow[];
      importId: string;
      confirmLegacy?: boolean;
      offset: number;
      board?: string;
    }) => unwrap(api.integrations.import.posts.$post({ json })),
  });
}

export function useFinishImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (count: number) => unwrap(api.integrations.import.done.$post({ json: { count } })),
    onSuccess: () =>
      Promise.all(
        ["posts", "counts", "boards", "tags", "audit"].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}

export const useAudit = (kind?: "content" | "people" | "settings" | "developer") =>
  useInfiniteQuery({
    queryKey: ["audit", kind ?? "all"],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.integrations.audit.$get({
          query: { before: pageParam ? String(pageParam) : undefined, kind },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });

export function useAddComment(postId: number) {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (body: {
      body: string;
      name?: string;
      parentId?: number;
      status?: string;
      captchaToken?: string;
    }) => unwrap(api.posts[":id"].comments.$post({ param: { id: String(postId) }, json: body })),
    onSuccess: invalidate,
  });
}

export function useDeleteComment(postId: number) {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (commentId: number) =>
      withStepUp(() =>
        unwrap(
          api.posts[":id"].comments[":commentId"].$delete({
            param: { id: String(postId), commentId: String(commentId) },
          }),
        ),
      ),
    onSuccess: invalidate,
  });
}

export function useEditComment(postId: number) {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: ({
      commentId,
      ...json
    }: {
      commentId: number;
      body: string;
      captchaToken?: string;
    }) =>
      unwrap(
        api.posts[":id"].comments[":commentId"].$patch({
          param: { id: String(postId), commentId: String(commentId) },
          json,
        }),
      ),
    onSuccess: invalidate,
  });
}

export type HistoryTarget = { postId: number; commentId?: number };

const historyKey = (target: HistoryTarget) => [
  "post",
  target.postId,
  "history",
  target.commentId ?? null,
];

export const useHistory = (target: HistoryTarget) =>
  useQuery({
    queryKey: historyKey(target),
    queryFn: async () => {
      const id = String(target.postId);
      if (target.commentId === undefined) {
        return (await unwrap(api.posts[":id"].revisions.$get({ param: { id } }))).versions;
      }
      const commentId = String(target.commentId);
      const { versions } = await unwrap(
        api.posts[":id"].comments[":commentId"].revisions.$get({ param: { id, commentId } }),
      );
      return versions.map((version) => ({ ...version, title: "" }));
    },
  });

export function useDeleteRevision(target: HistoryTarget) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (revisionId: number) => {
      const id = String(target.postId);
      const param = { id, revisionId: String(revisionId) };
      return target.commentId === undefined
        ? unwrap(api.posts[":id"].revisions[":revisionId"].$delete({ param }))
        : unwrap(
            api.posts[":id"].comments[":commentId"].revisions[":revisionId"].$delete({
              param: { ...param, commentId: String(target.commentId) },
            }),
          );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: historyKey(target) }),
  });
}

export function useUpdatePost(id: number) {
  const qc = useQueryClient();
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (patch: {
      board?: string;
      status?: Status;
      title?: string;
      body?: string;
      assigneeId?: number | null;
      tagIds?: number[];
      impact?: PriorityLevel | null;
      effort?: PriorityLevel | null;
      privateStatus?: string | null;
      captchaToken?: string;
    }) => unwrap(api.posts[":id"].$patch({ param: { id: String(id) }, json: patch })),
    onSuccess: (_, patch) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["triage", id] });
      if (patch.status) {
        window.setTimeout(() => qc.invalidateQueries({ queryKey: ["post-card", id] }), 3000);
      }
    },
  });
}

export function useUpdatePosts() {
  const qc = useQueryClient();
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: ({
      posts,
      patchFor,
      onProgress,
    }: {
      posts: Post[];
      patchFor: (tagIds: number[]) => {
        board?: string;
        status?: Status;
        assigneeId?: number | null;
        tagIds?: number[];
      };
      onProgress: (done: number) => void;
    }) =>
      updateEach(
        posts,
        async ({ id }) => {
          const param = { id: String(id) };
          const current = await unwrap(api.posts[":id"].$get({ param }));
          const json = patchFor(current.tags.map((tag) => tag.id));
          await unwrap(api.posts[":id"].$patch({ param, json }));
        },
        onProgress,
      ),
    onSettled: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["triage"] });
    },
  });
}

export function insertByVotes(pages: Post[][], post: Post): Post[][] {
  const after = (row: Post) =>
    row.voteCount < post.voteCount || (row.voteCount === post.voteCount && row.id < post.id);
  const at = pages.findIndex((page) => page.some(after));
  if (at === -1) {
    if (!pages.length) return [[post]];
    return pages.map((page, i) => (i === pages.length - 1 ? [...page, post] : page));
  }
  return pages.map((page, i) => {
    if (i !== at) return page;
    const j = page.findIndex(after);
    return [...page.slice(0, j), post, ...page.slice(j)];
  });
}

export function useMovePost() {
  const qc = useQueryClient();
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: ({ post, status }: { post: Post; status: Status }) =>
      unwrap(api.posts[":id"].$patch({ param: { id: String(post.id) }, json: { status } })),
    onMutate: async ({ post, status }) => {
      await qc.cancelQueries({ queryKey: ["posts", "pages"] });
      const lanes = qc.getQueriesData<InfiniteData<Post[]>>({ queryKey: ["posts", "pages"] });
      const counts = qc.getQueryData<Record<string, number>>(["counts", undefined]);
      for (const [key, data] of lanes) {
        const filters = key[2] as Record<string, unknown> | undefined;
        if (!data || Object.keys(filters ?? {}).join() !== "status") continue;
        if (filters?.status === post.status) {
          const pages = data.pages.map((page) => page.filter((row) => row.id !== post.id));
          qc.setQueryData(key, { ...data, pages });
        } else if (filters?.status === status) {
          qc.setQueryData(key, { ...data, pages: insertByVotes(data.pages, { ...post, status }) });
        }
      }
      if (counts) {
        qc.setQueryData(["counts", undefined], {
          ...counts,
          [post.status]: Math.max(0, (counts[post.status] ?? 1) - 1),
          [status]: (counts[status] ?? 0) + 1,
        });
      }
      return { lanes, counts };
    },
    onError: (_error, _move, saved) => {
      for (const [key, data] of saved?.lanes ?? []) qc.setQueryData(key, data);
      if (saved?.counts) qc.setQueryData(["counts", undefined], saved.counts);
    },
    onSettled: (_data, _error, { post }) => {
      invalidate();
      qc.invalidateQueries({ queryKey: ["triage", post.id] });
      window.setTimeout(() => qc.invalidateQueries({ queryKey: ["post-card", post.id] }), 3000);
    },
  });
}

export function useDeletePost(id: number) {
  const invalidate = useInvalidatePosts();
  return useMutation({
    mutationFn: (reason?: string) =>
      withStepUp(() =>
        unwrap(
          api.posts[":id"].$delete({ param: { id: String(id) }, query: reason ? { reason } : {} }),
        ),
      ),
    onSuccess: invalidate,
  });
}

function useInvalidateChangelog() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["changelog"] });
}

export const useChangelog = (enabled = true, staff = false) =>
  useQuery({
    queryKey: ["changelog", "list", staff],
    refetchInterval: 30_000,
    queryFn: () => unwrap(api.changelog.$get()),
    enabled,
  });

export const useChangelogEntry = (id: number | undefined, staff = false) =>
  useQuery({
    queryKey: ["changelog", id, staff],
    refetchInterval: 30_000,
    queryFn: () => unwrap(api.changelog[":id"].$get({ param: { id: String(id) } })),
    enabled: id !== undefined,
  });

export interface ChangelogDraft {
  publicationStatus?: ChangelogPublicationStatus;
  publishAt?: number;
  title: string;
  body?: string;
  markdown?: string;
  postIds?: number[];
  imageUrl?: string;
  contributorIds: number[];
}

export function useCreateChangelogEntry() {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: (body: ChangelogDraft) => unwrap(api.changelog.$post({ json: body })),
    onSuccess: invalidate,
  });
}

export function useUpdateChangelogEntry(id: number) {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: (body: ChangelogDraft) =>
      unwrap(api.changelog[":id"].$patch({ param: { id: String(id) }, json: body })),
    onSuccess: invalidate,
  });
}

export const useChangelogPeople = (enabled = true) =>
  useQuery({
    queryKey: ["changelog-people"],
    queryFn: () => unwrap(api.changelog.people.$get()),
    enabled,
  });

export const usePeople = (q: string, enabled = true) =>
  useQuery({
    queryKey: ["people", q],
    queryFn: () => unwrap(api.people.$get({ query: { q: q || undefined } })),
    enabled,
    placeholderData: keepPreviousData,
  });

export const useVoters = (postId: number, enabled: boolean) =>
  useQuery({
    queryKey: ["voters", postId],
    queryFn: () => unwrap(api.posts[":id"].voters.$get({ param: { id: String(postId) } })),
    enabled,
    staleTime: 10_000,
  });

export const useNotifications = (enabled: boolean) =>
  useQuery({
    queryKey: ["notifications"],
    queryFn: () => unwrap(api.notifications.$get()),
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

export function useReadNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id?: number) =>
      id === undefined
        ? unwrap(api.notifications.read.$post())
        : unwrap(api.notifications[":id"].read.$post({ param: { id: String(id) } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useDeleteChangelogEntry(id: number) {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: () => unwrap(api.changelog[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: invalidate,
  });
}

export function useAddChangelogComment(id: number) {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(api.changelog[":id"].comments.$post({ param: { id: String(id) }, json: { body } })),
    onSuccess: invalidate,
  });
}

export function useDeleteChangelogComment(id: number) {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: (commentId: number) =>
      withStepUp(() =>
        unwrap(
          api.changelog[":id"].comments[":commentId"].$delete({
            param: { id: String(id), commentId: String(commentId) },
          }),
        ),
      ),
    onSuccess: invalidate,
  });
}

export function useChangelogReaction(id: number) {
  const invalidate = useInvalidateChangelog();
  return useMutation({
    mutationFn: (reaction: ChangelogReaction) =>
      unwrap(
        api.changelog[":id"].reactions.$post({ param: { id: String(id) }, json: { reaction } }),
      ),
    onSuccess: invalidate,
  });
}

export function useCreateBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => unwrap(api.boards.$post({ json: { name } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["boards"] }),
  });
}

export function useRenameBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, name }: { slug: string; name: string }) =>
      unwrap(api.boards[":slug"].$patch({ param: { slug }, json: { name } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["boards"] }),
        qc.invalidateQueries({ queryKey: ["posts"] }),
      ]),
  });
}

export function useReorderBoards() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => unwrap(api.boards.order.$put({ json: { ids } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["boards"] }),
  });
}

export function useDeleteBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) =>
      withStepUp(() => unwrap(api.boards[":slug"].$delete({ param: { slug } }))),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["boards"] }),
        qc.invalidateQueries({ queryKey: ["posts"] }),
        qc.invalidateQueries({ queryKey: ["counts"] }),
        qc.invalidateQueries({ queryKey: ["post-authors"] }),
      ]),
  });
}

export const useBoardForm = (slug: string | undefined) =>
  useQuery({
    queryKey: ["boards", slug, "form"],
    queryFn: () => unwrap(api.boards[":slug"].form.$get({ param: { slug: slug ?? "" } })),
    enabled: Boolean(slug),
    staleTime: 60_000,
  });

export function useSaveBoardForm(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: BoardFormInput) =>
      unwrap(api.boards[":slug"].form.$put({ param: { slug }, json })),
    onSuccess: (saved) => qc.setQueryData(["boards", slug, "form"], saved),
  });
}

export function useWipeBoard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, confirm }: { slug: string; confirm: string }) =>
      withStepUp(() =>
        unwrap(api.boards[":slug"].wipe.$post({ param: { slug }, json: { confirm } })),
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["posts"] }),
        qc.invalidateQueries({ queryKey: ["post"] }),
        qc.invalidateQueries({ queryKey: ["counts"] }),
        qc.invalidateQueries({ queryKey: ["post-authors"] }),
      ]),
  });
}

function refreshTags(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["tags"] }),
    qc.invalidateQueries({ queryKey: ["posts"] }),
    qc.invalidateQueries({ queryKey: ["post"] }),
    qc.invalidateQueries({ queryKey: ["tasks"] }),
    qc.invalidateQueries({ queryKey: ["task"] }),
  ]);
}

export function useTags(enabled = true) {
  return useQuery({
    queryKey: ["tags"],
    queryFn: () => unwrap(api.tags.$get()),
    enabled,
  });
}

export function useCreateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; color: TagColor; boardIds?: number[] }) =>
      unwrap(api.tags.$post({ json: body })),
    onSuccess: () => refreshTags(qc),
  });
}

export function useUpdateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: number;
      name?: string;
      color?: TagColor;
      boardIds?: number[];
    }) => unwrap(api.tags[":id"].$patch({ param: { id: String(id) }, json: patch })),
    onSuccess: () => refreshTags(qc),
  });
}

export function useDeleteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => unwrap(api.tags[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => refreshTags(qc),
  });
}

export const useRules = () =>
  useQuery({
    queryKey: ["rules"],
    queryFn: () => unwrap(api.rules.$get()),
    staleTime: 60_000,
  });

export function useCreateRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      title: string;
      body: string;
      tagId: number | null;
      boardId: number | null;
    }) => unwrap(api.rules.$post({ json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rules"] }),
  });
}

export function useUpdateRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...json
    }: {
      id: number;
      title?: string;
      body?: string;
      tagId?: number | null;
      boardId?: number | null;
    }) => unwrap(api.rules[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rules"] }),
  });
}

export function useDeleteRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => unwrap(api.rules[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rules"] }),
  });
}

export const useStaffPage = () =>
  useQuery({
    queryKey: ["staff-page"],
    queryFn: () => unwrap(api["staff-page"].$get()),
  });

export const useStaffPageManage = () =>
  useQuery({
    queryKey: ["staff-page", "manage"],
    queryFn: () => unwrap(api["staff-page"].manage.$get()),
  });

function refreshStaffPage(qc: ReturnType<typeof useQueryClient>) {
  return qc.invalidateQueries({ queryKey: ["staff-page"] });
}

export function useToggleStaffPage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      unwrap(api["staff-page"].settings.$put({ json: { enabled } })),
    onSuccess: () =>
      Promise.all([refreshStaffPage(qc), qc.invalidateQueries({ queryKey: ["me"] })]),
  });
}

export function useCreateStaffGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => unwrap(api["staff-page"].groups.$post({ json: { name } })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useRenameStaffGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      unwrap(api["staff-page"].groups[":id"].$patch({ param: { id: String(id) }, json: { name } })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useDeleteStaffGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api["staff-page"].groups[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useReorderStaffGroups() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => unwrap(api["staff-page"].groups.order.$patch({ json: { ids } })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

interface StaffEntryFields {
  groupId?: number | null;
  title?: string;
  bio?: string;
  photoUrl?: string;
}

export function useCreateStaffEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: StaffEntryFields & { userId: number }) =>
      unwrap(api["staff-page"].entries.$post({ json })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useUpdateStaffEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: StaffEntryFields & { id: number }) =>
      unwrap(api["staff-page"].entries[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useDeleteStaffEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api["staff-page"].entries[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useUpdateStaffBio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, bio }: { id: number; bio: string }) =>
      unwrap(
        api["staff-page"].entries[":id"].bio.$patch({ param: { id: String(id) }, json: { bio } }),
      ),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export function useReorderStaffEntries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { groupId: number | null; ids: number[] }) =>
      unwrap(api["staff-page"].entries.order.$patch({ json })),
    onSuccess: () => refreshStaffPage(qc),
  });
}

export const useAuthMethods = () =>
  useQuery({
    queryKey: ["auth-methods"],
    queryFn: () => unwrap(api.auth.methods.$get()),
    staleTime: 60_000,
  });

export const useLinkedAccounts = () =>
  useQuery({
    queryKey: ["auth-links"],
    queryFn: () => unwrap(api.auth.links.$get()),
  });

export function useUnlinkAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: string) =>
      unwrap(api.auth.links[":provider"].$delete({ param: { provider } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["auth-links"] }),
  });
}

export const useProviders = () =>
  useQuery({
    queryKey: ["auth-providers"],
    queryFn: () => unwrap(api.auth.providers.$get()),
  });

export function useSaveProvider(id: AuthProviderId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      clientId: string;
      secret?: string;
      enabled: boolean;
      allowSignup: boolean;
    }) => unwrap(api.auth.providers[":provider"].$put({ param: { provider: id }, json })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["auth-providers"] }),
        qc.invalidateQueries({ queryKey: ["auth-methods"] }),
      ]),
  });
}

export function useDeleteProvider(id: AuthProviderId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.auth.providers[":provider"].$delete({ param: { provider: id } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["auth-providers"] }),
        qc.invalidateQueries({ queryKey: ["auth-methods"] }),
      ]),
  });
}

export const useSettings = (enabled = true) =>
  useQuery({
    queryKey: ["settings"],
    queryFn: () => unwrap(api.settings.$get()),
    enabled,
  });

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      allowGuestFeedback?: boolean;
      changelogEnabled?: boolean;
      changelogComments?: boolean;
      changelogReactions?: boolean;
      assignmentMode?: AssignmentMode;
      postboundEnabled?: boolean;
      postboundFrom?: string;
      postboundApiKey?: string;
      smtpHost?: string;
      smtpEnabled?: boolean;
      smtpPort?: number;
      smtpUser?: string;
      smtpPass?: string;
      smtpFrom?: string;
      smtpSecure?: boolean;
      discordEnabled?: boolean;
      discordWebhookUrl?: string;
      teamsEnabled?: boolean;
      teamsWebhookUrl?: string;
      oauthOnly?: boolean;
      customerTags?: boolean;
      customerTagsRequired?: boolean;
      slackEnabled?: boolean;
      slackWebhookUrl?: string;
      slackChangelog?: boolean;
      slackSplit?: boolean;
      slackChangelogWebhookUrl?: string;
      discordChangelog?: boolean;
      discordSplit?: boolean;
      discordChangelogWebhookUrl?: string;
      teamsChangelog?: boolean;
      teamsSplit?: boolean;
      teamsChangelogWebhookUrl?: string;
      notifyVoters?: boolean;
      voteLimit?: number;
      uploadLimitEnabled?: boolean;
      uploadLimitImageMb?: number;
      uploadLimitVideoMb?: number;
      triageEnabled?: boolean;
      triageBoards?: string[];
      digestEnabled?: boolean;
      digestDay?: number;
      digestHour?: number;
      inboundEnabled?: boolean;
      inboundSecret?: string;
      aiEnabled?: boolean;
      aiBaseUrl?: string;
      aiModel?: string;
      aiApiKey?: string;
      captchaPosts?: boolean;
      captchaComments?: boolean;
      captchaLogin?: boolean;
      captchaSetup?: boolean;
      captchaProvider?: "" | CaptchaProvider;
      recaptchaSiteKey?: string;
      recaptchaSecret?: string;
      hcaptchaSiteKey?: string;
      hcaptchaSecret?: string;
      captchaClear?: "recaptcha" | "hcaptcha";
      analyticsEnabled?: boolean;
      analyticsId?: string;
      installPrompt?: boolean;
      roadmapEnabled?: boolean;
      taskOnPlanned?: boolean;
      taskOnProgress?: boolean;
    }) => unwrap(api.settings.$patch({ json })),
    onSuccess: (data, json) => {
      qc.setQueryData(["settings"], data);
      for (const queryKey of settingsSaveRefetches(json)) qc.invalidateQueries({ queryKey });
    },
  });
}

export const settingsSaveRefetches = (patch: { voteLimit?: number }) => [
  ["me"],
  ["auth-methods"],
  ...(patch.voteLimit === undefined ? [] : [["vote-budget"]]),
];

export function useTestEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.settings.email.test.$post()),
    onSettled: () => qc.invalidateQueries({ queryKey: ["settings"] }),
  });
}

export function useSaveBranding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      accent?: string;
      logoUrl?: string;
      logoDarkUrl?: string;
      faviconUrl?: string;
      shareImageUrl?: string;
      siteName?: string;
      siteDescription?: string;
    }) => unwrap(api.settings.branding.$patch({ json })),
    onSuccess: (data) => {
      applyAccent(data.accent);
      qc.setQueryData(["settings"], data);
      return qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useInviteStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) =>
      withStepUp(() => unwrap(api.settings.invites.$post({ json: { email } }))),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
      ]),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.settings.invites[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: (data) => qc.setQueryData(["settings"], data),
  });
}

export function useRemoveStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      withStepUp(() => unwrap(api.settings.staff[":id"].$delete({ param: { id: String(id) } }))),
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      return Promise.all([
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
        qc.invalidateQueries({ queryKey: ["settings-roles"] }),
      ]);
    },
  });
}

export const useInvite = (token: string | undefined) =>
  useQuery({
    queryKey: ["invite", token],
    queryFn: () => unwrap(api.auth.invite[":token"].$get({ param: { token: token ?? "" } })),
    enabled: Boolean(token),
    retry: false,
  });

export const useMySubscription = (enabled: boolean) =>
  useQuery({
    queryKey: ["subscription", "me"],
    enabled,
    queryFn: () => unwrap(api["changelog-subscribers"].me.$get()),
  });

export function useSubscribeChangelog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kinds: ChangelogSection[]) =>
      unwrap(api["changelog-subscribers"].me.$post({ json: { kinds } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["subscription", "me"] }),
  });
}

export function useUnsubscribeChangelog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api["changelog-subscribers"].me.unsubscribe.$post()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["subscription", "me"] }),
  });
}

export const useSubscription = (token: string) =>
  useQuery({
    queryKey: ["subscription", token],
    queryFn: () => unwrap(api["changelog-subscribers"][":token"].$get({ param: { token } })),
    retry: false,
  });

export const usePostCard = () =>
  useQuery({
    queryKey: ["post-card"],
    queryFn: () => unwrap(api.settings["post-card"].$get()),
  });

export function useSavePostCard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (svg: string | null): Promise<{ custom: boolean }> =>
      svg === null
        ? unwrap(api.settings["post-card"].$delete())
        : unwrap(api.settings["post-card"].$put({ json: { svg } })),
    onSuccess: (data) => qc.setQueryData(["post-card"], data),
  });
}

export const useLinkPreview = (id: number) =>
  useQuery({
    queryKey: ["link-preview", id],
    queryFn: () => unwrap(api.posts[":id"]["link-preview"].$get({ param: { id: String(id) } })),
  });

export function useSaveLinkPreview(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { title: string; image: string }) =>
      unwrap(api.posts[":id"]["link-preview"].$put({ param: { id: String(id) }, json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["link-preview", id] }),
  });
}

export const useLeaveSubscription = (token: string) =>
  useMutation({
    mutationFn: () =>
      unwrap(api["changelog-subscribers"][":token"].unsubscribe.$post({ param: { token } })),
  });

export const useUnsubscribe = (token: string) =>
  useQuery({
    queryKey: ["unsubscribe", token],
    queryFn: () => unwrap(api.unsubscribe[":token"].$get({ param: { token } })),
    retry: false,
  });

export function useSetUnsubscribed(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (subscribe: boolean) =>
      unwrap(
        api.unsubscribe[":token"].$post({
          param: { token },
          query: subscribe ? { subscribe: "1" } : {},
        }),
      ),
    onSuccess: (data) => {
      qc.setQueryData(["unsubscribe", token], data);
      return qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export const useWorkspaceUsers = (enabled = true) =>
  useQuery({
    queryKey: ["settings-users"],
    queryFn: () => unwrap(api.settings.users.$get()),
    enabled,
  });

export function useUpdateWorkspaceUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: { id: number; suspended?: boolean; roleIds?: number[] }) =>
      withStepUp(
        async () =>
          (await unwrap(api.settings.users[":id"].$patch({ param: { id: String(id) }, json }))) as {
            pending?: boolean;
          },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["settings-roles"] }),
      ]),
  });
}

export function useDeleteWorkspaceUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      withStepUp(() => unwrap(api.settings.users[":id"].$delete({ param: { id: String(id) } }))),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["settings-roles"] }),
      ]),
  });
}

export function useClearUserBio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.settings.users[":id"].bio.$delete({ param: { id: String(id) } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
        qc.invalidateQueries({ queryKey: ["profile"] }),
      ]),
  });
}

export const useRoles = () =>
  useQuery({
    queryKey: ["settings-roles"],
    queryFn: () => unwrap(api.settings.roles.$get()),
  });

export function useCreateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { name: string; permissions: Permission[] }) =>
      withStepUp(() => unwrap(api.settings.roles.$post({ json }))),
    onSuccess: (data) => qc.setQueryData(["settings-roles"], data),
  });
}

export function useUpdateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...json
    }: {
      id: number;
      name?: string;
      permissions?: Permission[];
      iconUrl?: string;
    }) =>
      withStepUp(() =>
        unwrap(api.settings.roles[":id"].$patch({ param: { id: String(id) }, json })),
      ),
    onSuccess: (data) => {
      qc.setQueryData(["settings-roles"], data);
      qc.invalidateQueries({ queryKey: ["posts"] });
      qc.invalidateQueries({ queryKey: ["post"] });
      qc.invalidateQueries({ queryKey: ["settings-users"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useReorderRoles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => unwrap(api.settings.roles.order.$patch({ json: { ids } })),
    onSuccess: (data) => qc.setQueryData(["settings-roles"], data),
  });
}

export function useDeleteRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      withStepUp(() => unwrap(api.settings.roles[":id"].$delete({ param: { id: String(id) } }))),
    onSuccess: (data) => qc.setQueryData(["settings-roles"], data),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      name?: string;
      password?: string;
      currentPassword?: string;
      avatarUrl?: string;
      bio?: string;
      emailUpdates?: boolean;
      emailDigest?: boolean;
    }) => unwrap(api.auth.me.$patch({ json })),
    onSuccess: () =>
      Promise.all(
        [
          "me",
          "posts",
          "post",
          "changelog",
          "settings",
          "settings-users",
          "two-factor",
          "profile",
          "profile-visibility",
        ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      ),
  });
}

export function useAcceptInvite(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { email: string; name: string; password: string; captchaToken?: string }) =>
      unwrap(api.auth.invite[":token"].$post({ param: { token }, json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useAuth() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["me"] });
  return {
    login: useMutation({
      mutationFn: async (json: { email: string; password: string; captchaToken?: string }) =>
        (await unwrap(api.auth.login.$post({ json }))) as { ok: boolean; twoFactor?: boolean },
      onSuccess: refresh,
    }),
    setup: useMutation({
      mutationFn: (json: {
        email: string;
        password: string;
        name: string;
        captchaToken?: string;
        setupKey?: string;
      }) => unwrap(api.auth.setup.$post({ json })),
      onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["boards"] })]),
    }),
    logout: useMutation({
      mutationFn: () => unwrap(api.auth.logout.$post()),
      onSuccess: () => {
        clearAllDrafts();
        qc.setQueryData(["me"], (current) =>
          current ? { ...current, user: null, identity: null } : current,
        );
        return refresh();
      },
    }),
  };
}
