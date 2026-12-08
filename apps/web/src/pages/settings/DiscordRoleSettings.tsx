import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import {
  useDiscordGuildRoles,
  useDiscordRoles,
  useSaveDiscordRoleLinks,
  useSaveDiscordRoleSync,
  useSyncDiscordRoles,
} from "../../lib/discordRoles";
import { timeAgo } from "../../lib/format";
import { can, useMe } from "../../lib/queries";

type DiscordRole = { id: string; name: string; color: string | null };

export function DiscordRoleSettings() {
  const { data: me } = useMe();
  const allowed = can(me, "manage_settings") && can(me, "manage_roles");
  const { data } = useDiscordRoles(allowed);
  const save = useSaveDiscordRoleSync();
  const guild = useDiscordGuildRoles();
  const saveLinks = useSaveDiscordRoleLinks();
  const sync = useSyncDiscordRoles();
  const toast = useToast();
  const [token, setToken] = useState("");
  const [guildId, setGuildId] = useState("");
  const [links, setLinks] = useState<Record<string, number>>({});

  const savedGuild = data?.guildId ?? "";
  const savedLinks = data ? JSON.stringify(data.links) : "";

  useEffect(() => {
    setGuildId(savedGuild);
  }, [savedGuild]);

  useEffect(() => {
    if (!savedLinks) return;
    const parsed = JSON.parse(savedLinks) as { discordRoleId: string; roleId: number }[];
    setLinks(Object.fromEntries(parsed.map((link) => [link.discordRoleId, link.roleId])));
  }, [savedLinks]);

  if (!allowed || !data) return null;

  const discordRoles: DiscordRole[] =
    guild.data?.roles ??
    data.links.map((link) => ({ id: link.discordRoleId, name: link.discordName, color: null }));
  const gone = guild.data
    ? data.links.filter((link) => !guild.data.roles.some((role) => role.id === link.discordRoleId))
    : [];

  function submit(event: FormEvent) {
    event.preventDefault();
    const movedServer = guildId.trim() !== savedGuild;
    save.mutate(
      { botToken: token.trim() || undefined, guildId: guildId.trim() },
      {
        onSuccess: () => {
          setToken("");
          if (movedServer) guild.reset();
          toast({ message: "Discord bot saved." });
        },
      },
    );
  }

  function saveMapping() {
    saveLinks.mutate(
      discordRoles
        .filter((role) => links[role.id])
        .map((role) => ({
          discordRoleId: role.id,
          discordName: role.name,
          roleId: links[role.id] as number,
        })),
      { onSuccess: () => toast({ message: "Role links saved." }) },
    );
  }

  const report = data.lastSync;

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <SectionHead title="Discord role sync">
          Give people UserCue roles that match their roles in your Discord server. It works for
          people who sign in with Discord or link it from their account page. Roles sync when they
          sign in and every hour. Create a bot in the Discord Developer Portal, invite it to your
          server, and paste its token here. It needs no permissions and the token is stored
          encrypted.
        </SectionHead>
        <div className="flex flex-wrap gap-2">
          <label className="flex min-w-[14rem] flex-[2] flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Bot token</span>
            <input
              className="input"
              type="password"
              value={token}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              placeholder={
                data.tokenSet ? "Leave blank to keep the current token" : "Paste the bot token"
              }
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Server ID</span>
            <input
              className="input font-mono"
              value={guildId}
              inputMode="numeric"
              maxLength={20}
              placeholder="123456789012345678"
              onChange={(e) => setGuildId(e.target.value)}
            />
            <span className="px-1 text-[11px] text-faint">
              In Discord, turn on Developer Mode under Advanced, then right-click the server and
              choose Copy Server ID.
            </span>
          </label>
        </div>
        <Checkbox
          checked={data.enabled}
          disabled={save.isPending || !data.tokenSet || !data.guildId}
          onChange={(enabled) => save.mutate({ enabled })}
        >
          Sync roles from Discord
        </Checkbox>
        <div className="flex items-center gap-2">
          <ErrorText error={save.error} />
          <div className="flex-1" />
          {data.tokenSet && (
            <button
              type="button"
              className="btn-quiet h-9 px-3"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  { botToken: null, enabled: false },
                  { onSuccess: () => toast({ message: "Discord bot token removed." }) },
                )
              }
            >
              Remove token
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>

      {data.tokenSet && data.guildId && (
        <div className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h3 className="text-[12px] font-medium">Role links</h3>
              <p className="mt-1 text-[12px] text-muted">
                Pick a UserCue role for each Discord role you want to sync. Sync only adds and
                removes linked roles, so other roles you give by hand stay. The owner role can't be
                synced, and roles with dashboard access count towards your staff seats.
              </p>
            </div>
            <button
              type="button"
              className="btn-ghost h-8 shrink-0 px-3"
              disabled={guild.isPending}
              onClick={() => guild.mutate()}
            >
              {guild.isPending
                ? "Loading…"
                : guild.data
                  ? "Reload roles"
                  : "Load roles from Discord"}
            </button>
          </div>
          <ErrorText error={guild.error} />
          {guild.data && guild.data.roles.length === 0 && (
            <p className="text-[12px] text-muted">This server has no roles to link.</p>
          )}
          {gone.length > 0 && (
            <p className="text-[12px] text-muted">
              No longer in Discord, so saving removes their links:{" "}
              {gone.map((link) => `@${link.discordName}`).join(", ")}
            </p>
          )}
          {discordRoles.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {discordRoles.map((role) => (
                <li key={role.id} className="flex items-center gap-3">
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
                    <span
                      className="size-2.5 shrink-0 rounded-full bg-line"
                      style={role.color ? { background: role.color } : undefined}
                    />
                    <span className="truncate">@{role.name}</span>
                  </span>
                  <div className="w-48 shrink-0">
                    <Select
                      label={`UserCue role for ${role.name}`}
                      value={String(links[role.id] ?? 0)}
                      options={[
                        { value: "0", label: "Don't sync" },
                        ...data.roles.map((item) => ({ value: String(item.id), label: item.name })),
                      ]}
                      onChange={(value) =>
                        setLinks((current) => ({ ...current, [role.id]: Number(value) }))
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] text-faint">
              {data.linkedPeople === 1
                ? "1 person has linked Discord."
                : `${data.linkedPeople} people have linked Discord.`}{" "}
              {report &&
                (report.ok
                  ? `Last sync ${timeAgo(report.at)}: ${report.updated} of ${report.checked} people changed.`
                  : `Last sync failed ${timeAgo(report.at)}: ${report.message}`)}
            </p>
            <div className="flex-1" />
            <ErrorText error={saveLinks.error ?? sync.error} />
            <button
              type="button"
              className="btn-quiet h-9 px-3"
              disabled={!data.enabled || sync.isPending || data.syncing}
              onClick={() => sync.mutate(undefined)}
            >
              {sync.isPending || data.syncing ? "Syncing…" : "Sync now"}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={saveLinks.isPending}
              onClick={saveMapping}
            >
              Save links
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
