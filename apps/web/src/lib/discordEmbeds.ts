import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DiscordEmbedKind, DiscordEmbedTemplate } from "@usercue/shared";
import { api, unwrap } from "./api";

const KEY = ["discord-embeds"] as const;

export function useDiscordEmbeds(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.settings["discord-embeds"].$get()),
    enabled,
  });
}

export function useSaveDiscordEmbed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, template }: { kind: DiscordEmbedKind; template: DiscordEmbedTemplate }) =>
      unwrap(api.settings["discord-embeds"][":kind"].$put({ param: { kind }, json: template })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useResetDiscordEmbed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kind: DiscordEmbedKind) =>
      unwrap(api.settings["discord-embeds"][":kind"].$delete({ param: { kind } })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
