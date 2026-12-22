import { type FormEvent, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { CopyField, ErrorText, useToast } from "../../components/ui";
import {
  useCreateGithubWebhookSecret,
  useGithubSettings,
  useRemoveGithubWebhookSecret,
  useSaveGithubToken,
} from "../../lib/githubQueries";

export function GithubSettings() {
  const { data } = useGithubSettings();
  const save = useSaveGithubToken();
  const createSecret = useCreateGithubWebhookSecret();
  const removeSecret = useRemoveGithubWebhookSecret();
  const toast = useToast();
  const [token, setToken] = useState("");

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    save.mutate(token.trim(), {
      onSuccess: () => {
        setToken("");
        toast({ message: "GitHub token saved." });
      },
    });
  }

  const webhookUrl = `${window.location.origin}/api/github/webhook`;
  const secret = createSecret.data?.secret;

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <SectionHead title="GitHub">
          Staff can link issues, pull requests, and releases to a suggestion. Public repositories
          work without a token. Add a read-only token for private repositories and higher rate
          limits. It is stored encrypted.
        </SectionHead>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Access token</span>
          <input
            className="input"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={data.tokenSet ? "Leave blank to keep the current token" : "Optional"}
          />
        </label>
        <div className="flex items-center gap-2">
          <ErrorText error={save.error} />
          <div className="flex-1" />
          {data.tokenSet && (
            <button
              type="button"
              className="btn-quiet h-9 px-3"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(null, { onSuccess: () => toast({ message: "GitHub token removed." }) })
              }
            >
              Remove token
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!token.trim() || save.isPending}>
            Save
          </button>
        </div>
      </form>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-[12px] font-medium">Automatic updates</h3>
          <p className="mt-1 text-[12px] text-muted">
            Optional. Add a webhook in your GitHub repository settings with this URL, content type{" "}
            <code>application/json</code>, and the secret below. Choose the Issues, Pull requests,
            and Releases events. Linked items then update as soon as they change.
          </p>
        </div>
        <CopyField label="Payload URL" value={webhookUrl} />
        {secret && <CopyField label="Secret, shown once" value={secret} />}
        <div className="flex items-center gap-2">
          <p className="text-[12px] text-faint">
            {data.webhookSecretSet ? "Webhook is set up." : "Webhook is off."}
          </p>
          <div className="flex-1" />
          {data.webhookSecretSet && (
            <button
              type="button"
              className="btn-quiet h-8 px-3"
              disabled={removeSecret.isPending}
              onClick={() => {
                if (
                  !confirm(
                    "Turn off automatic updates? The current GitHub webhook stops working straight away.",
                  )
                ) {
                  return;
                }
                createSecret.reset();
                removeSecret.mutate(undefined, {
                  onError: (cause) => toast({ message: cause.message, tone: "error" }),
                });
              }}
            >
              Turn off
            </button>
          )}
          <button
            type="button"
            className="btn-ghost h-8 px-3"
            disabled={createSecret.isPending}
            onClick={() => {
              if (
                data.webhookSecretSet &&
                !confirm(
                  "Create a new secret? The current GitHub webhook stops working until you update it.",
                )
              ) {
                return;
              }
              createSecret.mutate(undefined, {
                onError: (cause) => toast({ message: cause.message, tone: "error" }),
              });
            }}
          >
            {data.webhookSecretSet ? "New secret" : "Create secret"}
          </button>
        </div>
      </div>
    </div>
  );
}
