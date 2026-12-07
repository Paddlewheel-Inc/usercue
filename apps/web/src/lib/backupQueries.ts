import { useMutation, useQuery } from "@tanstack/react-query";
import { api, restoreBackup, unwrap } from "./api";

export const useBackupStatus = () =>
  useQuery({
    queryKey: ["backup-status"],
    queryFn: () => unwrap(api.backup.status.$get()),
  });

export const useRestoreBackup = () =>
  useMutation({
    mutationFn: ({ file, replace }: { file: File; replace: boolean }) =>
      restoreBackup(file, replace),
  });
