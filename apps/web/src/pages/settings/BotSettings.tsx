import {
  API_KEY_EXPIRIES,
  API_KEY_EXPIRY_LABELS,
  type ApiKeyExpiry,
  BIO_LIMIT,
  BOT_LIMITS,
} from "@usercue/shared";
import { type FormEvent, useRef, useState } from "react";
import { AllowedIpsField, ipLines } from "../../components/AllowedIpsField";
import { AutoTextarea } from "../../components/AutoTextarea";
import { BotBadge } from "../../components/BotBadge";
import { Plus, Trash } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import {
  Avatar,
  Checkbox,
  CopyField,
  ErrorText,
  scrollToCentre,
  useToast,
} from "../../components/ui";
import { UPLOAD_FAILED, uploadImage } from "../../lib/api";
import {
  type Bot,
  type BotRole,
  useBots,
  useCreateBot,
  useCreateBotKey,
  useDeleteBot,
  useRegenerateBotKey,
  useRevokeBotKey,
  useUpdateBot,
} from "../../lib/botQueries";
import { dateTimeLabel, timeAgo } from "../../lib/format";
import { useMe } from "../../lib/queries";

interface Draft {
  name: string;
  avatarUrl: string;
  description: string;
  roleIds: number[];
}

const EMPTY: Draft = { name: "", avatarUrl: "", description: "", roleIds: [] };

export function BotSettings() {
  const { data, isLoading, error } = useBots();
  const [creating, setCreating] = useState(false);

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  const { used, max } = data.limit;
  const full = max !== null && used >= max;

  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-4">
        <SectionHead title="Bots">
          A bot is an account for a tool, like a Discord bot or a script. It posts under its own
          name and picture with a robot icon, does what its roles allow through the API, and can't
          sign in. Bots don't take a staff seat.
        </SectionHead>
        {max !== null && (
          <p
            className={`rounded-2xl px-4 py-3 text-[12px] ${full ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-hover/60 text-muted"}`}
          >
            {used} of {max} {max === 1 ? "bot" : "bots"} used on this plan.
            {full && " Upgrade to Pro for more, or delete a bot you no longer use."}
          </p>
        )}
        {creating ? (
          <NewBot roles={data.roles} onDone={() => setCreating(false)} />
        ) : (
          <div>
            <button
              type="button"
              className="btn-primary h-9"
              disabled={full}
              onClick={() => setCreating(true)}
            >
              <Plus />
              New bot
            </button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="flex items-baseline gap-2 text-[13px] font-medium">
          Workspace bots
          {data.bots.length > 0 && (
            <span className="text-[12px] text-faint tabular-nums">{data.bots.length}</span>
          )}
        </h2>
        {data.bots.length ? (
          <ul className="-mx-3 flex flex-col">
            {data.bots.map((bot) => (
              <BotRow key={bot.id} bot={bot} roles={data.roles} />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl bg-hover/60 px-4 py-8 text-center text-[12px] text-muted">
            No bots yet. Create one, then give its key to your tool.
          </p>
        )}
      </section>
    </div>
  );
}

function NewBot({ roles, onDone }: { roles: BotRole[]; onDone: () => void }) {
  const create = useCreateBot();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(EMPTY);

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { ...draft, name: draft.name.trim() },
      {
        onSuccess: () => {
          toast({ message: `${draft.name.trim()} is ready. Make a key for it below.` });
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-hover/40 p-4">
      <BotFields draft={draft} roles={roles} onChange={setDraft} disabled={create.isPending} />
      <ErrorText error={create.error} />
      <div className="flex justify-between gap-2">
        <button
          type="button"
          className="btn-quiet h-9 px-3"
          onClick={onDone}
          disabled={create.isPending}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary h-9"
          disabled={!draft.name.trim() || create.isPending}
        >
          {create.isPending ? "Creating…" : "Create bot"}
        </button>
      </div>
    </form>
  );
}

function BotFields({
  draft,
  roles,
  onChange,
  disabled,
}: {
  draft: Draft;
  roles: BotRole[];
  onChange: (draft: Draft) => void;
  disabled: boolean;
}) {
  const { data: me } = useMe();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<Error | null>(null);

  async function pick(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      onChange({ ...draft, avatarUrl: await uploadImage(file) });
    } catch (err) {
      setUploadError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <div className="flex items-center gap-3">
        <Avatar name={draft.name.trim() || "Bot"} src={draft.avatarUrl || null} size="lg" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pick(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="btn-ghost"
              disabled={disabled || uploading}
              onClick={() => input.current?.click()}
            >
              {uploading ? "Uploading…" : draft.avatarUrl ? "Change picture" : "Add picture"}
            </button>
            {draft.avatarUrl && (
              <button
                type="button"
                className="btn-quiet"
                disabled={disabled || uploading}
                onClick={() => onChange({ ...draft, avatarUrl: "" })}
              >
                Remove
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted">
            Your logo works well. JPEG, PNG, or SVG.
            {me?.uploadLimits.imageBytes
              ? ` Up to ${me.uploadLimits.imageBytes / 1_000_000} MB.`
              : ""}
          </p>
          <ErrorText error={uploadError} />
        </div>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Name</span>
        <input
          className="input"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          maxLength={BOT_LIMITS.name}
          placeholder="e.g. your company name"
          autoComplete="off"
          disabled={disabled}
        />
        <span className="px-1 text-[11px] text-faint">
          Shown on everything the bot posts. It can't match a staff member's name.
        </span>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">What it's for</span>
        <AutoTextarea
          className="input h-auto min-h-16 rounded-2xl py-2.5 leading-5"
          value={draft.description}
          maxLength={BIO_LIMIT}
          placeholder="e.g. Posts suggestions from our Discord server"
          onChange={(e) => onChange({ ...draft, description: e.target.value })}
          disabled={disabled}
        />
        <span className="flex px-1 text-[11px] text-faint">
          <span className="flex-1">Shown on the bot's profile.</span>
          <span>
            {draft.description.length}/{BIO_LIMIT}
          </span>
        </span>
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Roles</span>
        <p className="px-1 text-[12px] text-muted">
          Its keys can do whatever these roles allow. With no role it's a plain member that can
          post, comment and vote.
        </p>
        <div className="-mx-3 flex flex-col">
          {roles.map((role) => (
            <Checkbox
              key={role.id}
              className="w-[calc(100%+1.5rem)] rounded-xl px-3 py-2 transition-colors hover:bg-hover/50"
              checked={draft.roleIds.includes(role.id)}
              disabled={disabled || (!role.assignable && !draft.roleIds.includes(role.id))}
              onChange={(checked) =>
                onChange({
                  ...draft,
                  roleIds: checked
                    ? [...draft.roleIds, role.id]
                    : draft.roleIds.filter((id) => id !== role.id),
                })
              }
            >
              <span className="flex flex-wrap items-center gap-x-1.5">
                <span>{role.name}</span>
                {role.permissions.includes("dashboard") && (
                  <span className="text-[11px] text-faint">Staff access</span>
                )}
                {!role.assignable && (
                  <span className="text-[11px] text-faint">Has permissions you don't</span>
                )}
              </span>
            </Checkbox>
          ))}
        </div>
      </div>
    </>
  );
}

function BotRow({ bot, roles }: { bot: Bot; roles: BotRole[] }) {
  const [open, setOpen] = useState<"edit" | "keys" | null>(null);
  const update = useUpdateBot();
  const remove = useDeleteBot();
  const toast = useToast();

  function toggleSuspended() {
    update.mutate(
      { id: bot.id, suspended: !bot.suspended },
      {
        onSuccess: () =>
          toast({
            message: bot.suspended
              ? `${bot.name} is active again.`
              : `${bot.name} is suspended. Its keys stop working until you unsuspend it.`,
          }),
        onError: (cause) => toast({ message: cause.message, tone: "error" }),
      },
    );
  }

  function deleteBot() {
    if (
      !confirm(
        `Delete ${bot.name}? Its keys stop working straight away. Posts and comments it wrote stay, under its name.`,
      )
    ) {
      return;
    }
    remove.mutate(bot.id, {
      onSuccess: () => toast({ message: `${bot.name} deleted.` }),
      onError: (cause) => toast({ message: cause.message, tone: "error" }),
    });
  }

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-hover/40">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="pt-0.5">
            <Avatar name={bot.name} src={bot.avatarUrl} size="md" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="truncate text-[13px] font-medium">{bot.name}</span>
              <BotBadge />
              {bot.suspended && (
                <span className="chip h-5 bg-rose-500/10 px-2 text-[10px] text-rose-500">
                  Suspended
                </span>
              )}
            </p>
            {bot.description && (
              <p className="mt-0.5 text-[12px] whitespace-pre-line text-muted">{bot.description}</p>
            )}
            <p className="mt-0.5 text-[12px] text-faint">
              {bot.roles.map((role) => role.name).join(", ") || "Member"}
              {bot.createdBy ? ` · created by ${bot.createdBy} ` : " · created "}
              <span title={dateTimeLabel(bot.createdAt)}>{timeAgo(bot.createdAt)}</span>
              {" · "}
              {bot.keys.length === 0
                ? "no keys"
                : `${bot.keys.length} ${bot.keys.length === 1 ? "key" : "keys"}`}
            </p>
          </div>
        </div>
        {bot.canManage ? (
          <div className="flex shrink-0 flex-wrap items-center gap-1 pl-11 sm:pl-0">
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              aria-expanded={open === "keys"}
              onClick={() => setOpen(open === "keys" ? null : "keys")}
            >
              Keys
            </button>
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              aria-expanded={open === "edit"}
              onClick={() => setOpen(open === "edit" ? null : "edit")}
            >
              {open === "edit" ? "Cancel" : "Edit"}
            </button>
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={update.isPending}
              onClick={toggleSuspended}
            >
              {bot.suspended ? "Unsuspend" : "Suspend"}
            </button>
            <button
              type="button"
              className="btn-quiet h-7 px-2.5 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
              disabled={remove.isPending}
              onClick={deleteBot}
            >
              <Trash />
              Delete
            </button>
          </div>
        ) : (
          <p className="shrink-0 pl-11 text-[11px] text-faint sm:pl-0">Has permissions you don't</p>
        )}
      </div>
      {open === "edit" && <EditBot bot={bot} roles={roles} onDone={() => setOpen(null)} />}
      {open === "keys" && <BotKeys bot={bot} />}
    </li>
  );
}

function EditBot({ bot, roles, onDone }: { bot: Bot; roles: BotRole[]; onDone: () => void }) {
  const update = useUpdateBot();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>({
    name: bot.name,
    avatarUrl: bot.avatarUrl ?? "",
    description: bot.description,
    roleIds: bot.roles.map((role) => role.id),
  });
  const sameRoles =
    draft.roleIds.length === bot.roles.length &&
    bot.roles.every((role) => draft.roleIds.includes(role.id));

  function submit(e: FormEvent) {
    e.preventDefault();
    update.mutate(
      {
        id: bot.id,
        name: draft.name.trim(),
        avatarUrl: draft.avatarUrl,
        description: draft.description,
        roleIds: sameRoles ? undefined : draft.roleIds,
      },
      {
        onSuccess: () => {
          toast({ message: `${draft.name.trim()} saved.` });
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 sm:pl-11">
      <BotFields draft={draft} roles={roles} onChange={setDraft} disabled={update.isPending} />
      <ErrorText error={update.error} />
      <div className="flex justify-end">
        <button
          type="submit"
          className="btn-primary h-8 px-3"
          disabled={!draft.name.trim() || update.isPending}
        >
          {update.isPending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

function BotKeys({ bot }: { bot: Bot }) {
  const create = useCreateBotKey();
  const regenerate = useRegenerateBotKey();
  const revoke = useRevokeBotKey();
  const toast = useToast();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState<ApiKeyExpiry>("never");
  const [allowedIps, setAllowedIps] = useState("");
  const [created, setCreated] = useState<{ name: string; value: string } | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { id: bot.id, name: name.trim(), expiry, allowedIps: ipLines(allowedIps) },
      {
        onSuccess: (result) => {
          setCreated({ name: result.name, value: result.key });
          setName("");
          setExpiry("never");
          setAllowedIps("");
        },
      },
    );
  }

  function regenerateKey(keyId: number, keyName: string) {
    if (!confirm(`Regenerate “${keyName}”? The current key stops working straight away.`)) return;
    regenerate.mutate(
      { id: bot.id, keyId },
      {
        onSuccess: (result) => {
          setCreated({ name: result.name, value: result.key });
          regenerate.reset();
        },
        onError: (cause) => toast({ message: cause.message, tone: "error" }),
      },
    );
  }

  function revokeKey(keyId: number, keyName: string) {
    if (!confirm(`Revoke “${keyName}”? Anything using this key stops working.`)) return;
    revoke.mutate(
      { id: bot.id, keyId },
      {
        onSuccess: () => toast({ message: "Key revoked." }),
        onError: (cause) => toast({ message: cause.message, tone: "error" }),
      },
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:pl-11">
      {created && (
        <div
          key={created.value}
          ref={scrollToCentre}
          className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4"
        >
          <div className="flex items-start gap-2.5">
            <div className="min-w-0 flex-1">
              <h3 className="text-[13px] font-medium">{created.name} is ready</h3>
              <p className="mt-1 text-[12px] text-muted">
                Copy it now and put it in your tool's settings. It can't be shown again.
              </p>
            </div>
            <button type="button" className="btn-quiet h-7 px-2.5" onClick={() => setCreated(null)}>
              Done
            </button>
          </div>
          <CopyField label="API key" value={created.value} />
        </div>
      )}

      {bot.keys.length > 0 && (
        <ul className="flex flex-col gap-1">
          {bot.keys.map((key) => (
            <li
              key={key.id}
              className="flex min-w-0 flex-col gap-1 rounded-xl bg-hover/40 px-3 py-2 sm:flex-row sm:items-start sm:gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2">
                  <span className="truncate text-[13px]">{key.name}</span>
                  {key.expired && (
                    <span className="chip h-5 bg-rose-500/10 px-2 text-[10px] text-rose-500">
                      Expired
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-faint">
                  Created <span title={dateTimeLabel(key.createdAt)}>{timeAgo(key.createdAt)}</span>
                  {" · "}
                  {key.lastUsedAt === null ? "never used" : `used ${timeAgo(key.lastUsedAt)}`}
                  {" · "}
                  {key.expiresAt === null
                    ? "never expires"
                    : `${key.expired ? "expired" : "expires"} ${timeAgo(key.expiresAt)}`}
                  {key.allowedIps.length > 0 && ` · only from ${key.allowedIps.join(", ")}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {!key.expired && (
                  <button
                    type="button"
                    className="btn-quiet h-7 px-2.5"
                    disabled={regenerate.isPending}
                    onClick={() => regenerateKey(key.id, key.name)}
                  >
                    Regenerate
                  </button>
                )}
                <button
                  type="button"
                  className="btn-quiet h-7 px-2.5 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
                  disabled={revoke.isPending}
                  onClick={() => revokeKey(key.id, key.name)}
                >
                  Revoke
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3">
        <h3 className="text-[13px] font-medium">New key for {bot.name}</h3>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="input"
            aria-label="Key name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder="Name the key, e.g. Discord bot"
            autoComplete="off"
            disabled={create.isPending}
          />
          <div className="sm:w-44 sm:shrink-0">
            <Select
              label="Expiration"
              value={expiry}
              options={API_KEY_EXPIRIES.map((value) => ({
                value,
                label:
                  value === "never"
                    ? API_KEY_EXPIRY_LABELS[value]
                    : `Expires in ${API_KEY_EXPIRY_LABELS[value]}`,
              }))}
              onChange={setExpiry}
              disabled={create.isPending}
            />
          </div>
        </div>
        <AllowedIpsField value={allowedIps} onChange={setAllowedIps} disabled={create.isPending} />
        <p className="px-1 text-[11px] text-faint">
          If the bot runs on a server with a fixed address, add it above so a leaked key is useless
          anywhere else.
        </p>
        <ErrorText error={create.error} />
        <div className="flex justify-end">
          <button
            type="submit"
            className="btn-primary h-8 px-3"
            disabled={!name.trim() || create.isPending}
          >
            <Plus />
            {create.isPending ? "Creating…" : "Create key"}
          </button>
        </div>
      </form>
    </div>
  );
}
