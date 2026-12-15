import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

const route = api.settings.users[":id"].warnings;

export type Warning = InferResponseType<typeof route.$get, 200>["warnings"][number];

const key = (userId: number) => ["warnings", userId] as const;

export const useUserWarnings = (userId: number) =>
  useQuery({
    queryKey: key(userId),
    queryFn: () => unwrap(route.$get({ param: { id: String(userId) } })),
  });

function useInvalidate() {
  const qc = useQueryClient();
  return (userId: number) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: key(userId) }),
      qc.invalidateQueries({ queryKey: ["settings-users"] }),
    ]);
}

export function useWarnUser() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ userId, ...json }: { userId: number; reason: string; postId?: number | null }) =>
      unwrap(route.$post({ param: { id: String(userId) }, json })),
    onSuccess: (_data, { userId }) => invalidate(userId),
  });
}

export function useRemoveWarning() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ userId, warningId }: { userId: number; warningId: number }) =>
      unwrap(
        route[":warningId"].$delete({
          param: { id: String(userId), warningId: String(warningId) },
        }),
      ),
    onSuccess: (_data, { userId }) => invalidate(userId),
  });
}
