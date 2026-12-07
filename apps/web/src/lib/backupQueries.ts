import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export const useEmailSetupLinks = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.backup["password-setup"].email.$post()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backup-status"] }),
  });
};

export const useSetupLinks = () =>
  useMutation({
    mutationFn: () => unwrap(api.backup["password-setup"].links.$post()),
  });
