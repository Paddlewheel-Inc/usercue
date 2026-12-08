import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["team-board"] as const;

export function useTeamBoard(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api["team-board"].$get()),
    refetchInterval: 60_000,
    enabled,
  });
}

function useBoardMutation<T>(send: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export const usePostNote = () =>
  useBoardMutation((body: string) => unwrap(api["team-board"].$post({ json: { body } })));

export const useUpdateNote = () =>
  useBoardMutation(({ id, ...json }: { id: number; body?: string; pinned?: boolean }) =>
    unwrap(api["team-board"][":id"].$patch({ param: { id: String(id) }, json })),
  );

export const useDeleteNote = () =>
  useBoardMutation((id: number) =>
    unwrap(api["team-board"][":id"].$delete({ param: { id: String(id) } })),
  );
