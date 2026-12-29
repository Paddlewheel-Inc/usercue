import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const followKey = (id: number) => ["post", id, "follow"] as const;

export function useFollow(id: number) {
  return useQuery({
    queryKey: followKey(id),
    queryFn: () => unwrap(api.posts[":id"].follow.$get({ param: { id: String(id) } })),
  });
}

export function useSetFollow(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (following: boolean) => {
      const param = { param: { id: String(id) } };
      return following
        ? unwrap(api.posts[":id"].follow.$post(param))
        : unwrap(api.posts[":id"].follow.$delete(param));
    },
    onSuccess: (data) => qc.setQueryData(followKey(id), data),
  });
}

export function useFollowBoard(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (following: boolean) =>
      unwrap(api.boards[":slug"].follow.$put({ param: { slug }, json: { following } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["boards"] }),
  });
}
