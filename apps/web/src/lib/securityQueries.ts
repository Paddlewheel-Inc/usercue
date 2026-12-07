import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export const useSecurity = (enabled = true) =>
  useQuery({
    queryKey: ["security"],
    queryFn: () => unwrap(api.security.$get()),
    enabled,
  });

export function useTransferPrimaryOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) =>
      unwrap(api.security["primary-owner"].$post({ json: { userId } })),
    onSuccess: (data) => {
      qc.setQueryData(["security"], data);
      return qc.invalidateQueries({ queryKey: ["settings-users"] });
    },
  });
}
