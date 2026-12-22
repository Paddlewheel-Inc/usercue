import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, restoreBackup, unwrap } from "./api";
import { withStepUp } from "./stepUp";

export const useBackupStatus = () =>
  useQuery({
    queryKey: ["backup-status"],
    queryFn: () => unwrap(api.backup.status.$get()),
  });

export const useRestoreBackup = () =>
  useMutation({
    mutationFn: ({ file, replace }: { file: File; replace: boolean }) =>
      withStepUp(() => restoreBackup(file, replace)),
  });

export const useDownloadBackup = () =>
  useMutation({
    mutationFn: (_href: string) => withStepUp(() => unwrap(api.backup["download-check"].$post())),
    onSuccess: (_data, href) => window.location.assign(href),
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
