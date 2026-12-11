import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export const useMaintenance = (enabled = true) =>
  useQuery({
    queryKey: ["maintenance"],
    queryFn: () => unwrap(api.maintenance.$get()),
    enabled,
  });

export function useSaveMaintenance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { enabled: boolean; reason: string }) =>
      unwrap(api.maintenance.$put({ json })),
    onSuccess: (data) => {
      qc.setQueryData(["maintenance"], data);
      return qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}
