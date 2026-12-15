import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PmConfig, PmCreateMode, PmProvider } from "@usercue/shared";
import { api, unwrap } from "./api";

const KEY = ["project-management"] as const;

export type PmInput = {
  provider: PmProvider;
  secret?: string | null;
  config: PmConfig;
  createMode: PmCreateMode;
  createStatuses: string[];
  statusMap: Record<string, string>;
  enabled: boolean;
};

export function useProjectManagement(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api["project-management"].$get()),
    enabled,
  });
}

export function useSaveProjectManagement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: PmInput) => unwrap(api["project-management"].$put({ json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useDisconnectProjectManagement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api["project-management"].$delete()),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useProjectOptions() {
  return useMutation({
    mutationFn: () => unwrap(api["project-management"].options.$post()),
  });
}

export function useTestProjectManagement() {
  return useMutation({
    mutationFn: () => unwrap(api["project-management"].test.$post()),
  });
}

export function usePostCard(postId: number, enabled = true) {
  return useQuery({
    queryKey: ["post-card", postId],
    queryFn: () => unwrap(api.posts[":id"].card.$get({ param: { id: String(postId) } })),
    enabled,
  });
}

export function useCreateCard(postId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.posts[":id"].card.$post({ param: { id: String(postId) } })),
    onSuccess: (data) => qc.setQueryData(["post-card", postId], data),
  });
}

export function useUnlinkCard(postId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.posts[":id"].card.$delete({ param: { id: String(postId) } })),
    onSuccess: (data) => qc.setQueryData(["post-card", postId], data),
  });
}
