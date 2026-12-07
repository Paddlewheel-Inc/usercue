import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const param = (id: number) => ({ id: String(id) });
const previewKey = (postId: number) => ["post", postId, "previews"];
const progressKey = (postId: number) => ["post", postId, "progress"];

export const usePostPreviews = (postId: number) =>
  useQuery({
    queryKey: previewKey(postId),
    queryFn: () => unwrap(api.posts[":id"].previews.$get({ param: param(postId) })),
  });

export const usePostProgress = (postId: number) =>
  useQuery({
    queryKey: progressKey(postId),
    queryFn: () => unwrap(api.posts[":id"].progress.$get({ param: param(postId) })),
  });

function useRefresh(postId: number) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: previewKey(postId) }),
      qc.invalidateQueries({ queryKey: progressKey(postId) }),
      qc.invalidateQueries({ queryKey: ["post", postId, "github"] }),
    ]);
}

export function useAddPreview(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (json: { label: string; url: string; public: boolean }) =>
      unwrap(api.posts[":id"].previews.$post({ param: param(postId), json })),
    onSuccess: refresh,
  });
}

export function useUpdatePreview(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: ({
      previewId,
      ...json
    }: {
      previewId: number;
      label?: string;
      url?: string;
      public?: boolean;
    }) =>
      unwrap(
        api.posts[":id"].previews[":previewId"].$patch({
          param: { ...param(postId), previewId: String(previewId) },
          json,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useRemovePreview(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (previewId: number) =>
      unwrap(
        api.posts[":id"].previews[":previewId"].$delete({
          param: { ...param(postId), previewId: String(previewId) },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useInviteTesters(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: () => unwrap(api.posts[":id"].previews.invite.$post({ param: param(postId) })),
    onSuccess: refresh,
  });
}
