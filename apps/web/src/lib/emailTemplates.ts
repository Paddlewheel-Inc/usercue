import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EmailTemplate, EmailTemplateKind } from "@usercue/shared";
import { api, unwrap } from "./api";

const KEY = ["email-templates"] as const;

export function useEmailTemplates() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.settings["email-templates"].$get()),
  });
}

export function useSaveEmailTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, template }: { kind: EmailTemplateKind; template: EmailTemplate }) =>
      unwrap(api.settings["email-templates"][":kind"].$put({ param: { kind }, json: template })),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
