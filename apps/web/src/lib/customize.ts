import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export const useSiteCustomization = () =>
  useQuery({
    queryKey: ["customize", "site"],
    queryFn: () => unwrap(api.customize.site.$get()),
    staleTime: 60_000,
  });

export const useBrandingVisibility = () =>
  useQuery({
    queryKey: ["customize", "branding"],
    queryFn: () => unwrap(api.customize.branding.$get()),
  });

export function useSaveBrandingVisibility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (hidden: boolean) => unwrap(api.customize.branding.$patch({ json: { hidden } })),
    onSuccess: (data) => {
      qc.setQueryData(["customize", "branding"], data);
      return qc.invalidateQueries({ queryKey: ["customize", "site"] });
    },
  });
}

export const useAppIcon = () =>
  useQuery({
    queryKey: ["customize", "app-icon"],
    queryFn: () => unwrap(api.customize["app-icon"].$get()),
  });

export function useSaveAppIcon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => unwrap(api.customize["app-icon"].$put({ json: { url } })),
    onSuccess: (data) => qc.setQueryData(["customize", "app-icon"], data),
  });
}

export const useCustomIcons = (enabled = true) =>
  useQuery({
    queryKey: ["icons"],
    queryFn: () => unwrap(api.icons.$get()),
    enabled,
    staleTime: 60_000,
  });

export function useAddCustomIcon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { name: string; url: string }) => unwrap(api.icons.$post({ json })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["icons"] }),
  });
}

export function useDeleteCustomIcon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => unwrap(api.icons[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () =>
      Promise.all(
        ["icons", "workflow", "boards", "settings-roles", "me"].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}

export function useSetBoardIcon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, icon }: { slug: string; icon: string }) =>
      unwrap(api.icons.boards[":slug"].$put({ param: { slug }, json: { icon } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["boards"] }),
  });
}

export type SiteLinkFields = {
  label: string;
  url: string;
  icon: string;
  placement: "public" | "staff";
};

export const useSiteLinks = () =>
  useQuery({
    queryKey: ["links"],
    queryFn: () => unwrap(api.links.$get()),
    staleTime: 60_000,
  });

export const useManageLinks = () =>
  useQuery({
    queryKey: ["links", "manage"],
    queryFn: () => unwrap(api.links.manage.$get()),
  });

function useLinkMutation<T>(mutationFn: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["links"] }),
  });
}

export const useCreateLink = () =>
  useLinkMutation((json: SiteLinkFields) => unwrap(api.links.$post({ json })));

export const useUpdateLink = () =>
  useLinkMutation(({ id, ...json }: Partial<SiteLinkFields> & { id: number }) =>
    unwrap(api.links[":id"].$patch({ param: { id: String(id) }, json })),
  );

export const useDeleteLink = () =>
  useLinkMutation((id: number) => unwrap(api.links[":id"].$delete({ param: { id: String(id) } })));

export const useReorderLinks = () =>
  useLinkMutation((ids: number[]) => unwrap(api.links.order.$put({ json: { ids } })));
