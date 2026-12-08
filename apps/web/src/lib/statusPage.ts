import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["status-page"];

export const useStatusPage = () =>
  useQuery({
    queryKey: [...KEY, "public"],
    queryFn: () => unwrap(api["status-page"].$get()),
    refetchInterval: 60_000,
    retry: false,
  });

export const useStatusPageSettings = () =>
  useQuery({
    queryKey: [...KEY, "settings"],
    queryFn: () => unwrap(api["status-page"].settings.$get()),
  });

function useStatusMutation<T>(send: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (data) => {
      qc.setQueryData([...KEY, "settings"], data);
      return Promise.all([
        qc.invalidateQueries({ queryKey: [...KEY, "public"] }),
        qc.invalidateQueries({ queryKey: ["me"] }),
      ]);
    },
  });
}

export const useSaveStatusPage = () =>
  useStatusMutation((json: { enabled: boolean; title: string; intro: string }) =>
    unwrap(api["status-page"].settings.$put({ json })),
  );

export const useAddMonitor = () =>
  useStatusMutation((json: { name: string; url: string }) =>
    unwrap(api["status-page"].monitors.$post({ json })),
  );

export const useUpdateMonitor = () =>
  useStatusMutation(({ id, ...json }: { id: number; name: string; url: string }) =>
    unwrap(api["status-page"].monitors[":id"].$patch({ param: { id: String(id) }, json })),
  );

export const useDeleteMonitor = () =>
  useStatusMutation((id: number) =>
    unwrap(api["status-page"].monitors[":id"].$delete({ param: { id: String(id) } })),
  );

export const useCheckMonitor = () =>
  useStatusMutation((id: number) =>
    unwrap(api["status-page"].monitors[":id"].check.$post({ param: { id: String(id) } })),
  );

export const useReorderMonitors = () =>
  useStatusMutation((ids: number[]) =>
    unwrap(api["status-page"].monitors.order.$put({ json: { ids } })),
  );
