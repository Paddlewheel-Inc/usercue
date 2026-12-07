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

export function useSaveSecurity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { staffResetNeedsOwner?: boolean }) => unwrap(api.security.$patch({ json })),
    onSuccess: (data) => qc.setQueryData(["security"], data),
  });
}

export function useResetLink() {
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.security.users[":id"]["reset-link"].$post({ param: { id: String(id) } })),
  });
}

export interface ForgotResult {
  ok: true;
  emailAvailable: boolean;
  staffAskOwner: boolean;
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (json: { email: string; captchaToken?: string }) =>
      (await unwrap(api.auth.password.forgot.$post({ json }))) as ForgotResult,
  });
}

export const useResetInfo = (token: string) =>
  useQuery({
    queryKey: ["password-reset", token],
    queryFn: () => unwrap(api.auth.password.reset[":token"].$get({ param: { token } })),
    retry: false,
  });

export function useCompleteReset(token: string) {
  return useMutation({
    mutationFn: (password: string) =>
      unwrap(api.auth.password.reset[":token"].$post({ param: { token }, json: { password } })),
  });
}
