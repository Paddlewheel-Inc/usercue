import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["email-policy"] as const;
type PolicyPatch = Parameters<(typeof api.settings)["email-policy"]["$patch"]>[0]["json"];

export function useEmailPolicy() {
  return useQuery({ queryKey: KEY, queryFn: () => unwrap(api.settings["email-policy"].$get()) });
}

export function useSaveEmailPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: PolicyPatch) => unwrap(api.settings["email-policy"].$patch({ json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
