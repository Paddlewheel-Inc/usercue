import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { can, useMe } from "./queries";

const KEY = ["messages"] as const;

// Keyed by person, so signing in as someone else never shows the last person's messages.
export function useMessages(enabled = true) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: [...KEY, me?.user?.id ?? null],
    queryFn: () => unwrap(api.messages.$get()),
    enabled: enabled && Boolean(me?.user),
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: KEY }),
      qc.invalidateQueries({ queryKey: ["me"] }),
      qc.invalidateQueries({ queryKey: ["notifications"] }),
    ]);
}

export function useReadMessages() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => unwrap(api.messages.read.$post()),
    onSuccess: invalidate,
  });
}

export function useDeleteMessage() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: number) => unwrap(api.messages[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: invalidate,
  });
}

export function useSendMessage() {
  return useMutation({
    mutationFn: (json: { userId: number; subject: string; body: string; postId?: number | null }) =>
      unwrap(api.messages.$post({ json })),
  });
}

export function useCanMessage() {
  const { data: me } = useMe();
  return Boolean(
    me?.user && !me.user.suspended && (can(me, "manage_users") || can(me, "delete_posts")),
  );
}
