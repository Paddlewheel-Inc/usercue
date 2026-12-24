import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiKeyExpiry } from "@usercue/shared";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";
import { withStepUp } from "./stepUp";

const KEY = ["bots"] as const;

export type BotsPayload = InferResponseType<typeof api.settings.bots.$get, 200>;
export type Bot = BotsPayload["bots"][number];
export type BotRole = BotsPayload["roles"][number];

export interface BotInput {
  name?: string;
  avatarUrl?: string;
  description?: string;
  roleIds?: number[];
  suspended?: boolean;
}

export const useBots = () =>
  useQuery({ queryKey: KEY, queryFn: () => unwrap(api.settings.bots.$get()) });

export function useCreateBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: BotInput & { name: string }) =>
      withStepUp(() => unwrap(api.settings.bots.$post({ json }))),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useUpdateBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: BotInput & { id: number }) =>
      withStepUp(() =>
        unwrap(api.settings.bots[":id"].$patch({ param: { id: String(id) }, json })),
      ),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useDeleteBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      withStepUp(() => unwrap(api.settings.bots[":id"].$delete({ param: { id: String(id) } }))),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

export function useCreateBotKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...json
    }: {
      id: number;
      name: string;
      expiry: ApiKeyExpiry;
      allowedIps: string[];
    }) =>
      withStepUp(() =>
        unwrap(api.settings.bots[":id"].keys.$post({ param: { id: String(id) }, json })),
      ),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRegenerateBotKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, keyId }: { id: number; keyId: number }) =>
      withStepUp(() =>
        unwrap(
          api.settings.bots[":id"].keys[":keyId"].regenerate.$post({
            param: { id: String(id), keyId: String(keyId) },
          }),
        ),
      ),
    gcTime: 0,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRevokeBotKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, keyId }: { id: number; keyId: number }) =>
      unwrap(
        api.settings.bots[":id"].keys[":keyId"].$delete({
          param: { id: String(id), keyId: String(keyId) },
        }),
      ),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
