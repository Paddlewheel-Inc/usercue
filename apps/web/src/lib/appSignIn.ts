import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { withStepUp } from "./stepUp";

const route = api.settings["app-sign-in"];

export const useAppSignIn = () =>
  useQuery({
    queryKey: ["app-sign-in"],
    queryFn: () => unwrap(route.$get()),
  });

export function useSaveAppSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { enabled: boolean; trustEmails: boolean }) =>
      withStepUp(() => unwrap(route.$put({ json }))),
    onSuccess: (data) => qc.setQueryData(["app-sign-in"], data),
  });
}

export function useNewSigningSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => withStepUp(() => unwrap(route.secret.$post())),
    onSuccess: (data) => qc.setQueryData(["app-sign-in"], data.settings),
  });
}

export function useRevealSigningSecret() {
  return useMutation({
    mutationFn: () => withStepUp(() => unwrap(route.secret.reveal.$post())),
  });
}

export function exampleCode(origin: string) {
  return `import { createHmac, randomUUID } from "node:crypto";

const SECRET = process.env.USERCUE_SIGNING_SECRET;

function base64url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function userCueToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({
    sub: String(user.id),
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    iat: now,
    exp: now + 300,
    jti: randomUUID(),
    aud: "${origin}",
  });
  const signature = createHmac("sha256", SECRET)
    .update(\`\${header}.\${payload}\`)
    .digest("base64url");
  return \`\${header}.\${payload}.\${signature}\`;
}

export function userCueLink(user, next = "/") {
  const params = new URLSearchParams({ token: userCueToken(user), next });
  return \`${origin}/sso?\${params}\`;
}
`;
}
