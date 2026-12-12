import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ScheduleChange, UpdatesResponse } from "@usercue/shared";
import { api, unwrap } from "./api";

const KEY = ["update-status"];

export const useUpdateStatus = (
  options: {
    enabled?: boolean;
    polling?: boolean;
    pollWhile?: (latest: UpdatesResponse | undefined) => boolean;
  } = {},
) =>
  useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<UpdatesResponse> => unwrap(api.updates.status.$get()),
    enabled: options.enabled ?? true,
    refetchInterval: (query) =>
      options.polling || options.pollWhile?.(query.state.data) ? 3000 : false,
    retry: options.polling ? false : 3,
  });

export const useRequestUpdate = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: string) => unwrap(api.updates.update.$post({ json: { version } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

export const useCheckForUpdates = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.updates.check.$post()),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

export const useSaveSchedule = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (schedule: ScheduleChange) => unwrap(api.updates.schedule.$put({ json: schedule })),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};
