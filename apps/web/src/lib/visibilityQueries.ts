import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BoardVisibility, PostVisibility } from "@usercue/shared";
import { api, unwrap } from "./api";

export const useRoleChoices = (enabled = true) =>
  useQuery({
    queryKey: ["role-choices"],
    queryFn: () => unwrap(api.boards.roles.$get()),
    enabled,
    staleTime: 60_000,
  });

export function useSaveBoardVisibility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      slug,
      visibility,
      roleIds,
    }: {
      slug: string;
      visibility: BoardVisibility;
      roleIds: number[];
    }) =>
      unwrap(
        api.boards[":slug"].visibility.$put({ param: { slug }, json: { visibility, roleIds } }),
      ),
    onSuccess: () =>
      Promise.all(
        ["boards", "posts", "post", "counts"].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}

export function useSavePostVisibility(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { visibility: PostVisibility; roleIds: number[] }) =>
      unwrap(api.posts[":id"].visibility.$put({ param: { id: String(id) }, json })),
    onSuccess: () =>
      Promise.all(
        ["posts", "post", "counts"].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      ),
  });
}
