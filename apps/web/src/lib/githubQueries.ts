import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export type ValidationAnswer = "yes" | "partly" | "not_yet";

const param = (id: number) => ({ id: String(id) });
const key = (postId: number) => ["post", postId, "github"];

export const usePostGithub = (postId: number) =>
  useQuery({
    queryKey: key(postId),
    queryFn: () => unwrap(api.posts[":id"].github.$get({ param: param(postId) })),
  });

function useRefresh(postId: number) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: key(postId) }),
      qc.invalidateQueries({ queryKey: ["post", postId, "progress"] }),
    ]);
}

export function useAddGithubLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (json: { url: string; public: boolean }) =>
      unwrap(api.posts[":id"].github.$post({ param: param(postId), json })),
    onSuccess: refresh,
  });
}

export function useUpdateGithubLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: ({ linkId, ...json }: { linkId: number; public: boolean }) =>
      unwrap(
        api.posts[":id"].github[":linkId"].$patch({
          param: { ...param(postId), linkId: String(linkId) },
          json,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useRemoveGithubLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (linkId: number) =>
      unwrap(
        api.posts[":id"].github[":linkId"].$delete({
          param: { ...param(postId), linkId: String(linkId) },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useRefreshGithubLinks(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: () => unwrap(api.posts[":id"].github.refresh.$post({ param: param(postId) })),
    onSuccess: refresh,
  });
}

export function useAnswerValidation(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (json: { answer: ValidationAnswer; comment: string }) =>
      unwrap(api.posts[":id"].validation.$put({ param: param(postId), json })),
    onSuccess: refresh,
  });
}

export const useGithubSettings = () =>
  useQuery({
    queryKey: ["github-settings"],
    queryFn: () => unwrap(api.github.settings.$get()),
  });

export function useSaveGithubToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string | null) => unwrap(api.github.settings.$patch({ json: { token } })),
    onSuccess: (data) => qc.setQueryData(["github-settings"], data),
  });
}

export function useCreateGithubWebhookSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.github["webhook-secret"].$post()),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["github-settings"] }),
  });
}

export function useRemoveGithubWebhookSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.github["webhook-secret"].$delete()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["github-settings"] }),
  });
}
