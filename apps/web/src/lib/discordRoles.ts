import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["discord-roles"] as const;

export function useDiscordRoles(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api["discord-roles"].$get()),
    enabled,
    refetchInterval: (query) => (query.state.data?.syncing ? 3000 : false),
  });
}

export function useDiscordGuildRoles() {
  return useMutation({
    mutationFn: () => unwrap(api["discord-roles"].guild.$get()),
  });
}

function useSaving<T>(send: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export const useSaveDiscordRoleSync = () =>
  useSaving((json: { botToken?: string | null; guildId?: string; enabled?: boolean }) =>
    unwrap(api["discord-roles"].$put({ json })),
  );

export const useSaveDiscordRoleLinks = () =>
  useSaving((links: { discordRoleId: string; discordName: string; roleId: number }[]) =>
    unwrap(api["discord-roles"].links.$put({ json: { links } })),
  );

export const useSyncDiscordRoles = () => useSaving(() => unwrap(api["discord-roles"].sync.$post()));
