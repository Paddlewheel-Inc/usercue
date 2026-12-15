import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExtraConfirmation } from "@usercue/shared";
import { api, unwrap } from "./api";
import { clearAllDrafts } from "./drafts";
import { withStepUp } from "./stepUp";
import { createPasskey, getPasskey } from "./webauthn";

export const useSecurity = (enabled = true) =>
  useQuery({
    queryKey: ["security"],
    queryFn: () => unwrap(api.security.$get()),
    enabled,
  });

export const useApprovalCount = (enabled = true) =>
  useQuery({
    queryKey: ["approval-count"],
    queryFn: () => unwrap(api.security.approvals.count.$get()),
    enabled,
    refetchInterval: 60_000,
  });

export function useTransferPrimaryOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) =>
      withStepUp(() => unwrap(api.security["primary-owner"].$post({ json: { userId } }))),
    onSuccess: (data) => {
      qc.setQueryData(["security"], data);
      return qc.invalidateQueries({ queryKey: ["settings-users"] });
    },
  });
}

export function useSetCoOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, coOwner }: { id: number; coOwner: boolean }) =>
      withStepUp(() =>
        unwrap(
          api.security["co-owners"][":id"].$put({ param: { id: String(id) }, json: { coOwner } }),
        ),
      ),
    onSuccess: (data) => {
      qc.setQueryData(["security"], data);
      return qc.invalidateQueries({ queryKey: ["settings-users"] });
    },
  });
}

export function useSaveSecurity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: {
      staffResetNeedsOwner?: boolean;
      requireTwoFactorStaff?: boolean;
      ownerApproval?: boolean;
      extraConfirmations?: ExtraConfirmation[];
    }) => withStepUp(() => unwrap(api.security.$patch({ json }))),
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

export const useTwoFactor = (enabled = true) =>
  useQuery({
    queryKey: ["two-factor"],
    queryFn: () => unwrap(api.auth["two-factor"].$get()),
    enabled,
  });

export function useStartTwoFactor() {
  return useMutation({
    mutationFn: () => withStepUp(() => unwrap(api.auth["two-factor"].setup.$post())),
  });
}

export function useEnableTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => unwrap(api.auth["two-factor"].enable.$post({ json: { code } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["two-factor"] }),
        qc.invalidateQueries({ queryKey: ["me"] }),
      ]),
  });
}

export function useDisableTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => unwrap(api.auth["two-factor"].disable.$post({ json: { code } })),
    onSuccess: (data) => {
      qc.setQueryData(["two-factor"], data);
      return qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useNewRecoveryCodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      unwrap(api.auth["two-factor"]["recovery-codes"].$post({ json: { code } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["two-factor"] }),
  });
}

export function useTwoFactorLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => unwrap(api.auth.login["two-factor"].$post({ json: { code } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useDecideApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: "approve" | "reject" }) =>
      withStepUp(() =>
        unwrap(
          api.security.approvals[":id"][":decision"].$post({
            param: { id: String(id), decision },
          }),
        ),
      ),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["security"] }),
        qc.invalidateQueries({ queryKey: ["approval-count"] }),
        qc.invalidateQueries({ queryKey: ["settings"] }),
        qc.invalidateQueries({ queryKey: ["settings-users"] }),
        qc.invalidateQueries({ queryKey: ["settings-roles"] }),
      ]),
  });
}

export const usePasskeys = (enabled = true) =>
  useQuery({
    queryKey: ["passkeys"],
    queryFn: () => unwrap(api.auth.passkeys.$get()),
    enabled,
  });

export function useAddPasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const options = await withStepUp(() => unwrap(api.auth.passkeys.options.$post()));
      const response = await createPasskey(options);
      return unwrap(api.auth.passkeys.$post({ json: { name, response } }));
    },
    onSuccess: (data) => qc.setQueryData(["passkeys"], data),
  });
}

export function useRemovePasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      withStepUp(() => unwrap(api.auth.passkeys[":id"].$delete({ param: { id: String(id) } }))),
    onSuccess: (data) => qc.setQueryData(["passkeys"], data),
  });
}

export function usePasskeySignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const options = await unwrap(api.auth.login.passkey.options.$post());
      const response = await getPasskey(options);
      return unwrap(api.auth.login.passkey.$post({ json: { response } }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function usePasskeyTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const options = await unwrap(api.auth.login["two-factor"].passkey.options.$post());
      const response = await getPasskey(options);
      return unwrap(api.auth.login["two-factor"].passkey.$post({ json: { response } }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => withStepUp(() => unwrap(api.auth.account.$delete())),
    onSuccess: () => {
      clearAllDrafts();
      qc.clear();
    },
  });
}
