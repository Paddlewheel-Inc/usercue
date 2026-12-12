import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { useSaveSettings, useSettings } from "../../lib/queries";
import { DiscordEmbedSettings } from "./DiscordEmbedSettings";

export function ChatSettings() {
  const { data } = useSettings();
  return (
    <div className="flex flex-col gap-10">
      <SlackSettings />
      <DiscordSettings />
      {data?.discord.configured && <DiscordEmbedSettings />}
      <TeamsSettings />
    </div>
  );
}

function useChangelogTarget(saved: { changelog: boolean; split: boolean } | undefined) {
  const [changelog, setChangelog] = useState(false);
  const [split, setSplit] = useState(false);
  const [webhook, setWebhook] = useState("");

  useEffect(() => {
    if (!saved) return;
    setChangelog(saved.changelog);
    setSplit(saved.split);
    setWebhook("");
  }, [saved]);

  return { changelog, setChangelog, split, setSplit, webhook, setWebhook };
}

function ChangelogFields({
  target,
  configured,
  placeholder,
  enabled,
}: {
  target: ReturnType<typeof useChangelogTarget>;
  configured: boolean;
  placeholder: string;
  enabled: boolean;
}) {
  return (
    <>
      {!enabled && (
        <p className="px-1 text-[12px] text-faint">
          Changelog updates are only sent while workspace activity is turned on above.
        </p>
      )}
      <Checkbox checked={target.split} onChange={target.setSplit}>
        Use a separate webhook for the changelog
      </Checkbox>
      {target.split ? (
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Changelog webhook URL</span>
          <input
            className="input"
            type="password"
            value={target.webhook}
            onChange={(e) => target.setWebhook(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={configured ? "Leave blank to keep the current webhook" : placeholder}
          />
        </label>
      ) : (
        <Checkbox checked={target.changelog} onChange={target.setChangelog}>
          Also post changelog updates to this webhook
        </Checkbox>
      )}
    </>
  );
}

function SlackSettings() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(false);
  const target = useChangelogTarget(data?.slack);

  useEffect(() => {
    if (!data) return;
    setWebhook("");
    setEnabled(data.slack.enabled);
  }, [data?.slack]);

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        slackWebhookUrl: webhook.trim() || undefined,
        slackEnabled: enabled,
        slackChangelog: target.changelog,
        slackSplit: target.split,
        slackChangelogWebhookUrl: target.webhook.trim() || undefined,
      },
      { onSuccess: () => toast({ message: "Slack settings saved." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Slack">
        Post new suggestions, status changes, and comments to a Slack channel. Create an incoming
        webhook for the channel and paste its URL. It is encrypted and never shown again.
      </SectionHead>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Webhook URL</span>
        <input
          className="input"
          type="password"
          value={webhook}
          onChange={(e) => setWebhook(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={
            data.slack.configured
              ? "Leave blank to keep the current webhook"
              : "https://hooks.slack.com/services/…"
          }
        />
      </label>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Send workspace activity to Slack
      </Checkbox>
      <ChangelogFields
        target={target}
        enabled={enabled}
        configured={data.slack.changelogConfigured}
        placeholder="https://hooks.slack.com/services/…"
      />
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function DiscordSettings() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(Boolean(data?.discord.enabled));
  const target = useChangelogTarget(data?.discord);

  useEffect(() => {
    if (!data) return;
    setWebhook("");
    setEnabled(data.discord.enabled);
  }, [data?.discord]);

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        discordWebhookUrl: webhook.trim() || undefined,
        discordEnabled: enabled,
        discordChangelog: target.changelog,
        discordSplit: target.split,
        discordChangelogWebhookUrl: target.webhook.trim() || undefined,
      },
      { onSuccess: () => toast({ message: "Discord settings saved." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Discord">
        Post new suggestions, status changes, and comments to a Discord channel. Paste the webhook
        URL from the channel&apos;s Integrations settings. It is encrypted. We never show it again.
      </SectionHead>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Webhook URL</span>
        <input
          className="input"
          type="password"
          value={webhook}
          onChange={(e) => setWebhook(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={
            data.discord.configured
              ? "Leave blank to keep the current webhook"
              : "https://discord.com/api/webhooks/…"
          }
        />
      </label>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Send workspace activity to Discord
      </Checkbox>
      <ChangelogFields
        target={target}
        enabled={enabled}
        configured={data.discord.changelogConfigured}
        placeholder="https://discord.com/api/webhooks/…"
      />
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function TeamsSettings() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(Boolean(data?.teams.enabled));
  const target = useChangelogTarget(data?.teams);

  useEffect(() => {
    if (!data) return;
    setWebhook("");
    setEnabled(data.teams.enabled);
  }, [data?.teams]);

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      {
        teamsWebhookUrl: webhook.trim() || undefined,
        teamsEnabled: enabled,
        teamsChangelog: target.changelog,
        teamsSplit: target.split,
        teamsChangelogWebhookUrl: target.webhook.trim() || undefined,
      },
      { onSuccess: () => toast({ message: "Teams settings saved." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Teams">
        Post new suggestions, status changes, and comments to a Teams channel. Paste the incoming
        webhook from Workflows, or a classic connector URL. It is encrypted. We never show it again.
      </SectionHead>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Webhook URL</span>
        <input
          className="input"
          type="password"
          value={webhook}
          onChange={(e) => setWebhook(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={
            data.teams.configured
              ? "Leave blank to keep the current webhook"
              : "https://….logic.azure.com/workflows/…"
          }
        />
      </label>
      <Checkbox checked={enabled} onChange={setEnabled}>
        Send workspace activity to Teams
      </Checkbox>
      <ChangelogFields
        target={target}
        enabled={enabled}
        configured={data.teams.changelogConfigured}
        placeholder="https://….logic.azure.com/workflows/…"
      />
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}
