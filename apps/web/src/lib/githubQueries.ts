import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IssueTracker } from "@usercue/shared";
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

export function useAddIssueLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (json: { ref: string; provider?: IssueTracker; public: boolean }) =>
      unwrap(api.posts[":id"].issues.$post({ param: param(postId), json })),
    onSuccess: refresh,
  });
}

export function useUpdateIssueLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: ({ linkId, ...json }: { linkId: number; public: boolean }) =>
      unwrap(
        api.posts[":id"].issues[":linkId"].$patch({
          param: { ...param(postId), linkId: String(linkId) },
          json,
        }),
      ),
    onSuccess: refresh,
  });
}

export function useRemoveIssueLink(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: (linkId: number) =>
      unwrap(
        api.posts[":id"].issues[":linkId"].$delete({
          param: { ...param(postId), linkId: String(linkId) },
        }),
      ),
    onSuccess: refresh,
  });
}

export function useRefreshDevelopment(postId: number) {
  const refresh = useRefresh(postId);
  return useMutation({
    mutationFn: ({ github, issues }: { github: boolean; issues: boolean }) =>
      Promise.all([
        github ? unwrap(api.posts[":id"].github.refresh.$post({ param: param(postId) })) : null,
        issues ? unwrap(api.posts[":id"].issues.refresh.$post({ param: param(postId) })) : null,
      ]),
    onSuccess: refresh,
  });
}

const TRACKERS_KEY = ["tracker-settings"];

export const useTrackerSettings = () =>
  useQuery({
    queryKey: TRACKERS_KEY,
    queryFn: () => unwrap(api.trackers.settings.$get()),
  });

export function useSaveLinear() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { apiKey?: string | null; webhookSecret?: string | null }) =>
      unwrap(api.trackers.linear.$patch({ json })),
    onSuccess: (data) => qc.setQueryData(TRACKERS_KEY, data),
  });
}

export function useSaveJira() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { site?: string; email?: string; apiToken?: string | null }) =>
      unwrap(api.trackers.jira.$patch({ json })),
    onSuccess: (data) => qc.setQueryData(TRACKERS_KEY, data),
  });
}

export function useCreateJiraWebhookSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.trackers.jira["webhook-secret"].$post()),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: TRACKERS_KEY }),
  });
}

export function useRemoveJiraWebhookSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.trackers.jira["webhook-secret"].$delete()),
    onSuccess: () => qc.invalidateQueries({ queryKey: TRACKERS_KEY }),
  });
}

export function useTestTracker() {
  return useMutation({
    mutationFn: (provider: IssueTracker) =>
      unwrap(api.trackers[":provider"].test.$post({ param: { provider } })),
  });
}
