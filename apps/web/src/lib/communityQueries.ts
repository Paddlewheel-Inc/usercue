import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const POST_KEYS = ["posts", "post", "counts", "post-authors"];

function useRefresh() {
  const qc = useQueryClient();
  return (keys: string[]) =>
    Promise.all(keys.map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function usePinPost(id: number) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (pinned: boolean) =>
      unwrap(api.posts[":id"].pin.$post({ param: { id: String(id) }, json: { pinned } })),
    onSuccess: () => refresh(POST_KEYS),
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
    mutationFn: (json: { autoArchiveDays?: number }) =>
      unwrap(api.community.settings.$patch({ json })),
    onSuccess: (data) => qc.setQueryData(["community-settings"], data),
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
    mutationFn: (visible: boolean) => unwrap(api.profiles.me.$patch({ json: { visible } })),
    onSuccess: (data) => {
      qc.setQueryData(["profile-visibility"], data);
      return qc.invalidateQueries({ queryKey: ["profile"] });
    },
  });
}
