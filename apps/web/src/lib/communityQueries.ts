import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReportReason } from "@usercue/shared";
import { api, unwrap } from "./api";
import { useMe } from "./queries";
import { withStepUp } from "./stepUp";

const POST_KEYS = ["posts", "post", "counts", "post-authors"];

function useRefresh() {
  const qc = useQueryClient();
  return (keys: string[]) =>
    Promise.all(keys.map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function useReportContent() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (json: {
      postId: number;
      commentId?: number | null;
      reason: ReportReason;
      details?: string;
      captchaToken?: string;
    }) => unwrap(api.reports.$post({ json })),
    onSuccess: () => refresh(["reports", "report-count"]),
  });
}

const FALLBACK_POLL_MS = 60_000;
const LIVE_SAFETY_POLL_MS = 10 * 60_000;

function useReportPoll() {
  const { data: me } = useMe();
  return me?.liveUpdates ? LIVE_SAFETY_POLL_MS : FALLBACK_POLL_MS;
}

export function useReports(enabled = true) {
  const refetchInterval = useReportPoll();
  return useQuery({
    queryKey: ["reports"],
    queryFn: () => unwrap(api.reports.$get()),
    enabled,
    refetchInterval,
  });
}

export function useReportCount(enabled = true) {
  const refetchInterval = useReportPoll();
  return useQuery({
    queryKey: ["report-count"],
    queryFn: () => unwrap(api.reports.count.$get()),
    enabled,
    refetchInterval,
  });
}

export function useResolveReport() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (json: {
      postId: number;
      commentId: number | null;
      action: "dismiss" | "delete" | "suspend";
    }) => withStepUp(() => unwrap(api.reports.resolve.$post({ json }))),
    onSuccess: () => refresh(["reports", "report-count", "settings-users", ...POST_KEYS]),
  });
}

export function usePinPost(id: number) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (pinned: boolean) =>
      unwrap(api.posts[":id"].pin.$post({ param: { id: String(id) }, json: { pinned } })),
    onSuccess: () => refresh(POST_KEYS),
  });
}

export function useLockComments(id: number) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (locked: boolean) =>
      unwrap(api.posts[":id"].lock.$post({ param: { id: String(id) }, json: { locked } })),
    onSuccess: () => refresh(["post"]),
  });
}

export function usePinComment(postId: number) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, pinned }: { id: number; pinned: boolean }) =>
      unwrap(
        api.posts[":id"].comments[":commentId"].pin.$post({
          param: { id: String(postId), commentId: String(id) },
          json: { pinned },
        }),
      ),
    onSuccess: () => refresh(["post"]),
  });
}

export function useArchivePost(id: number) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (archived: boolean) =>
      unwrap(api.posts[":id"].archive.$post({ param: { id: String(id) }, json: { archived } })),
    onSuccess: () => refresh(POST_KEYS),
  });
}

export const useCommunitySettings = (enabled = true) =>
  useQuery({
    queryKey: ["community-settings"],
    queryFn: () => unwrap(api.community.settings.$get()),
    enabled,
  });

export function useSaveCommunitySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      autoArchiveDays?: number;
      reportNotify?: boolean;
      recapEnabled?: boolean;
      visitorGuide?: boolean;
      onlineIndicators?: boolean;
      lockClosedComments?: boolean;
      postCooldownSeconds?: number;
      commentCooldownSeconds?: number;
    }) => unwrap(api.community.settings.$patch({ json })),
    onSuccess: (data) => {
      qc.setQueryData(["community-settings"], data);
      return qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useSaveGuidelines() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ slug, guidelines }: { slug: string; guidelines: string }) =>
      unwrap(api.boards[":slug"].guidelines.$put({ param: { slug }, json: { guidelines } })),
    onSuccess: () => refresh(["boards"]),
  });
}

export const useProfile = (id: number | undefined) =>
  useQuery({
    queryKey: ["profile", id],
    queryFn: () => unwrap(api.profiles[":id"].$get({ param: { id: String(id) } })),
    enabled: id !== undefined && Number.isSafeInteger(id) && id > 0,
    retry: false,
  });

export const useProfileVisibility = (enabled = true) =>
  useQuery({
    queryKey: ["profile-visibility"],
    queryFn: () => unwrap(api.profiles.me.$get()),
    enabled,
  });

export function useSetProfileVisibility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { visible?: boolean; showOnline?: boolean }) =>
      unwrap(api.profiles.me.$patch({ json })),
    onSuccess: (data) => {
      qc.setQueryData(["profile-visibility"], data);
      return Promise.all([
        qc.invalidateQueries({ queryKey: ["profile"] }),
        qc.invalidateQueries({ queryKey: ["presence"] }),
      ]);
    },
  });
}
