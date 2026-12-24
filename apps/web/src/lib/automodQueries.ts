import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AutomodAction, AutomodTarget } from "@usercue/shared";
import { api, unwrap } from "./api";

const KEY = ["automod"] as const;

export interface AutomodDraft {
  pattern: string;
  appliesTo: AutomodTarget;
  action: AutomodAction;
}

export const useAutomod = () =>
  useQuery({ queryKey: KEY, queryFn: () => unwrap(api.automod.$get()) });

export function useSaveAutomodDefaults() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (defaults: boolean) => unwrap(api.automod.$patch({ json: { defaults } })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useCreateAutomodRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: AutomodDraft) => unwrap(api.automod.rules.$post({ json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useUpdateAutomodRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: Partial<AutomodDraft> & { id: number; enabled?: boolean }) =>
      unwrap(api.automod.rules[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useDeleteAutomodRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.automod.rules[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
