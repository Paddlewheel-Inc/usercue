import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export type ReleaseInput = {
  name: string;
  description: string;
  targetDate: string | null;
  released: boolean;
  changelogId: number | null;
};

export const useReleases = (enabled = true) =>
  useQuery({
    queryKey: ["releases"],
    queryFn: () => unwrap(api.releases.$get()),
    enabled,
    retry: false,
  });

export const usePostRelease = (postId: number, enabled = true) =>
  useQuery({
    queryKey: ["releases", "post", postId],
    queryFn: () => unwrap(api.posts[":id"].release.$get({ param: { id: String(postId) } })),
    enabled,
  });

function useReleaseMutation<T>(send: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["releases"] }),
        qc.invalidateQueries({ queryKey: ["me"] }),
      ]),
  });
}

export const useReleasesPage = () =>
  useReleaseMutation((enabled: boolean) =>
    unwrap(api.releases.settings.$put({ json: { enabled } })),
  );

export const useCreateRelease = () =>
  useReleaseMutation((json: ReleaseInput) => unwrap(api.releases.$post({ json })));

export const useUpdateRelease = () =>
  useReleaseMutation(({ id, ...json }: ReleaseInput & { id: number }) =>
    unwrap(api.releases[":id"].$patch({ param: { id: String(id) }, json })),
  );

export const useDeleteRelease = () =>
  useReleaseMutation((id: number) =>
    unwrap(api.releases[":id"].$delete({ param: { id: String(id) } })),
  );

export const useSetPostRelease = (postId: number) =>
  useReleaseMutation((releaseId: number | null) =>
    unwrap(api.posts[":id"].release.$put({ param: { id: String(postId) }, json: { releaseId } })),
  );

const day = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const localDay = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function releaseWhen(release: { targetDate: string | null; releasedAt: number | null }) {
  if (release.releasedAt) return `Released ${localDay.format(release.releasedAt * 1000)}`;
  if (release.targetDate)
    return `Planned for ${day.format(new Date(`${release.targetDate}T00:00:00Z`))}`;
  return "Planned";
}
