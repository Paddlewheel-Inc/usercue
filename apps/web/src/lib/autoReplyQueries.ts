import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["auto-replies"] as const;

export interface AutoReplyDraft {
  tagId: number;
  authorId?: number;
  persona?: { name: string; avatarUrl: string };
  body: string;
  enabled?: boolean;
  includeImported?: boolean;
}

export function useAutoReplies() {
  return useQuery({ queryKey: KEY, queryFn: () => unwrap(api["auto-replies"].$get()) });
}

export function useCreateAutoReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: AutoReplyDraft) => unwrap(api["auto-replies"].$post({ json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useUpdateAutoReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: Partial<AutoReplyDraft> & { id: number }) =>
      unwrap(api["auto-replies"][":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useDeleteAutoReply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api["auto-replies"][":id"].$delete({ param: { id: String(id) } })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
