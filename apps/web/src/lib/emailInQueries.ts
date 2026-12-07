import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

const KEY = ["email-in"] as const;
type EmailInPatch = Parameters<(typeof api.settings)["email-in"]["$patch"]>[0]["json"];

export function useEmailIn() {
  return useQuery({ queryKey: KEY, queryFn: () => unwrap(api.settings["email-in"].$get()) });
}

export function useSaveEmailIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: EmailInPatch) => unwrap(api.settings["email-in"].$patch({ json })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}

type ImapTest = Parameters<(typeof api.settings)["email-in"]["imap"]["test"]["$post"]>[0]["json"];

export function useTestImap() {
  return useMutation({
    mutationFn: (json: ImapTest) => unwrap(api.settings["email-in"].imap.test.$post({ json })),
  });
}
