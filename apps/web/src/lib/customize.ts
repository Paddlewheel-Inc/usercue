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
