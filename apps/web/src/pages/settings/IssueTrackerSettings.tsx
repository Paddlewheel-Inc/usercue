import type { IssueTracker } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { SettingsText } from "../../components/SettingsText";
import { CopyField, ErrorText, useToast } from "../../components/ui";
import {
  useCreateJiraWebhookSecret,
  useRemoveJiraWebhookSecret,
  useSaveJira,
  useSaveLinear,
  useTestTracker,
  useTrackerSettings,
} from "../../lib/githubQueries";

type Settings = NonNullable<ReturnType<typeof useTrackerSettings>["data"]>;

export function IssueTrackerSettings() {
  const { data } = useTrackerSettings();
  if (!data) return null;
  return (
    <>
      <LinearSettings data={data.linear} />
      <JiraSettings data={data.jira} />
    </>
  );
}

function TestButton({ provider, ready }: { provider: IssueTracker; ready: boolean }) {
  const test = useTestTracker();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className="btn-ghost h-9 px-3"
        disabled={!ready || test.isPending}
        onClick={() => test.mutate(provider)}
      >
        {test.isPending ? "Testing…" : "Test connection"}
      </button>
      {test.data && (
        <p className="text-[12px] text-emerald-600 dark:text-emerald-400" role="status">
          {test.data.message}
        </p>
      )}
      <ErrorText error={test.error} />
    </div>
  );
}

function LinearSettings({ data }: { data: Settings["linear"] }) {
  const save = useSaveLinear();
  const toast = useToast();
  const [apiKey, setApiKey] = useState("");
  const [signing, setSigning] = useState("");
  const webhookUrl = `${window.location.origin}/api/linear/webhook`;
  const ready = data.apiKeySet || data.usesProjectManagementKey;

  function submitKey(e: FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) return;
    save.mutate(
      { apiKey: apiKey.trim() },
      {
        onSuccess: () => {
          setApiKey("");
          toast({ message: "Linear API key saved." });
        },
      },
    );
  }

  function submitSecret(e: FormEvent) {
    e.preventDefault();
    if (!signing.trim()) return;
    save.mutate(
      { webhookSecret: signing.trim() },
      {
        onSuccess: () => {
          setSigning("");
          toast({ message: "Linear signing secret saved." });
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submitKey} className="flex flex-col gap-3">
        <SectionHead title="Linear">
          Staff can link Linear issues to a suggestion by pasting the issue link or its ID, like
          ABC-123. Create a personal API key in Linear under Settings, Account, Security & access.
          It is stored encrypted.
        </SectionHead>
        {data.usesProjectManagementKey && (
          <p className="px-1 text-[12px] text-muted">
            <SettingsText text="Using the API key from Settings, Project management. Add a key below to use a different one." />
          </p>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">API key</span>
          <input
            className="input"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={data.apiKeySet ? "Leave blank to keep the current key" : "lin_api_…"}
          />
        </label>
        <div className="flex items-start gap-2">
          <ErrorText error={save.error} />
          <div className="flex-1" />
          <TestButton provider="linear" ready={ready} />
          {data.apiKeySet && (
            <button
              type="button"
              className="btn-quiet h-9 px-3"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  { apiKey: null },
                  { onSuccess: () => toast({ message: "Linear API key removed." }) },
                )
              }
            >
              Remove key
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!apiKey.trim() || save.isPending}>
            Save
          </button>
        </div>
      </form>
      <form onSubmit={submitSecret} className="flex flex-col gap-3">
        <div>
          <h3 className="text-[12px] font-medium">Automatic updates</h3>
          <p className="mt-1 text-[12px] text-muted">
            Optional. In Linear, open Settings, API, and add a webhook with this URL. Choose the
            Issues data change event, then paste the webhook's signing secret here. Linked issues
            then update as soon as they change.
          </p>
        </div>
        <CopyField label="Webhook URL" value={webhookUrl} />
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Signing secret</span>
          <input
            className="input"
            type="password"
            value={signing}
            onChange={(e) => setSigning(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              data.webhookSecretSet ? "Leave blank to keep the current secret" : "lin_wh_…"
            }
          />
        </label>
        <div className="flex items-center gap-2">
          <p className="text-[12px] text-faint">
            {data.webhookSecretSet ? "Webhook is set up." : "Webhook is off."}
          </p>
          <div className="flex-1" />
          {data.webhookSecretSet && (
            <button
              type="button"
              className="btn-quiet h-8 px-3"
              disabled={save.isPending}
              onClick={() => save.mutate({ webhookSecret: null })}
            >
              Turn off
            </button>
          )}
          <button
            type="submit"
            className="btn-ghost h-8 px-3"
            disabled={!signing.trim() || save.isPending}
          >
            Save secret
          </button>
        </div>
      </form>
    </div>
  );
}

function JiraSettings({ data }: { data: Settings["jira"] }) {
  const save = useSaveJira();
  const createSecret = useCreateJiraWebhookSecret();
  const removeSecret = useRemoveJiraWebhookSecret();
  const toast = useToast();
  const [site, setSite] = useState(data.site);
  const [email, setEmail] = useState(data.email);
  const [token, setToken] = useState("");

  useEffect(() => {
    setSite(data.site);
    setEmail(data.email);
  }, [data.site, data.email]);

  const ready =
    (data.apiTokenSet && Boolean(data.site) && Boolean(data.email)) ||
    data.usesProjectManagementToken;
  const changed = site.trim() !== data.site || email.trim() !== data.email || token.trim() !== "";
  const webhookUrl = `${window.location.origin}/api/jira/webhook`;
  const secret = createSecret.data?.secret;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        site: site.trim(),
        email: email.trim(),
        ...(token.trim() ? { apiToken: token.trim() } : {}),
      },
      {
        onSuccess: () => {
          setToken("");
          toast({ message: "Jira settings saved." });
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <SectionHead title="Jira">
          Staff can link Jira Cloud issues to a suggestion by pasting the issue link or its key,
          like PROJ-123. Create an API token at id.atlassian.com under Security, API tokens, and add
          the email address of the account it belongs to. The token is stored encrypted.
        </SectionHead>
        {data.usesProjectManagementToken && (
          <p className="px-1 text-[12px] text-muted">
            <SettingsText text="Using the Jira connection from Settings, Project management. Fill these in to use a different account." />
          </p>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Site address</span>
          <input
            className="input"
            value={site}
            onChange={(e) => setSite(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://your-team.atlassian.net"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Account email</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">API token</span>
          <input
            className="input"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={data.apiTokenSet ? "Leave blank to keep the current token" : ""}
          />
        </label>
        <div className="flex items-start gap-2">
          <ErrorText error={save.error} />
          <div className="flex-1" />
          <TestButton provider="jira" ready={ready} />
          {data.apiTokenSet && (
            <button
              type="button"
              className="btn-quiet h-9 px-3"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  { apiToken: null },
                  { onSuccess: () => toast({ message: "Jira API token removed." }) },
                )
              }
            >
              Remove token
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!changed || save.isPending}>
            Save
          </button>
        </div>
      </form>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-[12px] font-medium">Automatic updates</h3>
          <p className="mt-1 text-[12px] text-muted">
            Optional, and needs a Jira admin. In Jira, open Settings, System, WebHooks, and create a
            webhook with this URL and the secret below. Choose the Issue updated and Issue deleted
            events. Linked issues then update as soon as they change.
          </p>
        </div>
        <CopyField label="Webhook URL" value={webhookUrl} />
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
                  "Create a new secret? The current Jira webhook stops working until you update it.",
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
