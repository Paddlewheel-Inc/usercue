import {
  ACCENTS,
  API_KEY_EXPIRIES,
  API_KEY_EXPIRY_LABELS,
  type ApiKeyExpiry,
  CUSTOM_ICON_LIMITS,
  isHexColor,
  PERMISSION_GROUPS,
  PERMISSION_META,
  PERMISSIONS,
  type Permission,
  SITE_DEFAULTS,
  SITE_LIMITS,
  TAG_COLORS,
  type TagColor,
  tagColorHex,
} from "@usercue/shared";
import {
  type ComponentType,
  type FormEvent,
  type ReactNode,
  type SVGProps,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, Redirect, useParams } from "wouter";
import { AllowedIpsField, ipLines } from "../components/AllowedIpsField";
import { CustomIconChoices } from "../components/CustomIcons";
import {
  Alert,
  ArrowUp,
  ArrowUpRight,
  Bell,
  BoardView,
  BotIcon,
  Chart,
  Check,
  CheckSquare,
  ChevronDown,
  Comment,
  Copy,
  Flag,
  Gear,
  Heart,
  History,
  IdCard,
  ImageIcon,
  Key,
  Layers,
  LinkIcon,
  ListChecks,
  ListView,
  Lock,
  More,
  Palette,
  Plug,
  Plus,
  Search,
  Shield,
  Tag,
  Trash,
  UserIcon,
  UsersIcon,
  Workflow,
} from "../components/icons";
import { ProviderIcon } from "../components/OAuthButtons";
import { PostCardTemplate } from "../components/PostCardTemplate";
import { SectionHead } from "../components/SectionHead";
import { Select } from "../components/Select";
import { SettingsText } from "../components/SettingsText";
import {
  Avatar,
  Checkbox,
  CopyField,
  ErrorText,
  RoleStack,
  scrollToCentre,
  useToast,
} from "../components/ui";
import { WarnDialog, WarningHistory } from "../components/WarnDialog";
import { type ApiKey, UPLOAD_FAILED, uploadImage } from "../lib/api";
import { copyText } from "../lib/clipboard";
import {
  confirmChange,
  isLastSignInMethod,
  passwordSignInChange,
  permissionRemoval,
  providerChange,
  providerRemoval,
  suspendChange,
  userDeletion,
  userRoleRemoval,
} from "../lib/confirmChange";
import { useAddCustomIcon } from "../lib/customize";
import { dateTimeLabel, longDate, timeAgo } from "../lib/format";
import {
  type AuthProvider,
  can,
  useApiKeys,
  useBoards,
  useClearUserBio,
  useCreateApiKey,
  useCreateRole,
  useCreateTag,
  useDeleteProvider,
  useDeleteRole,
  useDeleteTag,
  useDeleteWorkspaceUser,
  useMe,
  useProviders,
  useRegenerateApiKey,
  useReorderRoles,
  useRevokeApiKey,
  useRoles,
  useSaveBranding,
  useSaveProvider,
  useSaveSettings,
  useSettings,
  useTags,
  useUpdateApiKey,
  useUpdateRole,
  useUpdateTag,
  useUpdateWorkspaceUser,
  useWorkspaceUsers,
} from "../lib/queries";
import { moveItem } from "../lib/reorder";
import { useApprovalCount, useResetLink } from "../lib/securityQueries";
import { canOpenSettingsPage, SETTINGS_PAGES, type SettingsPageId } from "../lib/settingsPages";
import { usePageTitle } from "../lib/title";
import { filterUsers } from "../lib/userSearch";
import { AdminShell } from "./Admin";
import { AnalyticsSettings } from "./settings/AnalyticsSettings";
import { AppIconSettings } from "./settings/AppIconSettings";
import { AppSignInSettings } from "./settings/AppSignInSettings";
import { AuditSettings } from "./settings/AuditSettings";
import { AutoReplySettings } from "./settings/AutoReplySettings";
import { BackupSettings } from "./settings/BackupSettings";
import { BoardAccessSettings } from "./settings/BoardAccessSettings";
import { BoardFormSettings } from "./settings/BoardFormSettings";
import { BotSettings } from "./settings/BotSettings";
import { BrandingVisibility } from "./settings/BrandingVisibility";
import { CaptchaSettings } from "./settings/CaptchaSettings";
import { CommunitySettings } from "./settings/CommunitySettings";
import { CustomCssSettings } from "./settings/CustomCssSettings";
import { DangerSettings } from "./settings/DangerSettings";
import { ErrorPageSettings } from "./settings/ErrorPageSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { HealthSettings } from "./settings/HealthSettings";
import { IconSettings } from "./settings/IconSettings";
import { IntegrationSettings } from "./settings/IntegrationSettings";
import { LinkSettings } from "./settings/LinkSettings";
import { MaintenanceSettings } from "./settings/MaintenanceSettings";
import { NotificationSettings } from "./settings/NotificationSettings";
import { ProjectManagementSettings } from "./settings/ProjectManagementSettings";
import { RuleSettings } from "./settings/RuleSettings";
import { SeasonalThemeSettings } from "./settings/SeasonalThemeSettings";
import { SecuritySettings } from "./settings/SecuritySettings";
import { StaffPageSettings } from "./settings/StaffPageSettings";
import { StaffSettings } from "./settings/StaffSettings";
import { UpdateSettings } from "./settings/UpdateSettings";
import { WorkflowSettings } from "./WorkflowSettings";

const TAB_ICONS: Record<SettingsPageId, ComponentType<SVGProps<SVGSVGElement>>> = {
  general: Gear,
  workflow: Workflow,
  branding: Palette,
  icons: ImageIcon,
  links: LinkIcon,
  maintenance: Alert,
  tags: Tag,
  "auto-replies": Comment,
  rules: ListChecks,
  "board-access": Lock,
  "post-forms": ListView,
  community: Flag,
  notifications: Bell,
  integrations: Plug,
  "project-management": BoardView,
  analytics: Chart,
  "api-keys": Key,
  team: UsersIcon,
  users: UserIcon,
  roles: Shield,
  bots: BotIcon,
  "staff-page": IdCard,
  auth: Lock,
  captchas: CheckSquare,
  security: Lock,
  audit: History,
  backups: Layers,
  updates: ArrowUp,
  health: Heart,
  danger: Alert,
};

const TABS = SETTINGS_PAGES.map((page) => ({ ...page, icon: TAB_ICONS[page.id] }));

const GROUPS = [
  { id: "workspace", label: "Workspace", icon: Gear },
  { id: "boards", label: "Boards", icon: ListView },
  { id: "connections", label: "Connections", icon: Plug },
  { id: "people", label: "People", icon: UsersIcon },
  { id: "security", label: "Security", icon: Shield },
  { id: "data", label: "Data", icon: Layers },
] as const;

type SettingsTab = SettingsPageId;

export function Settings() {
  const { data: me } = useMe();
  const { data: approvalCount } = useApprovalCount(Boolean(me?.user?.owner));
  const pendingApprovals = approvalCount?.pending ?? 0;
  const params = useParams<{ tab?: string }>();
  const requested = TABS.some((tab) => tab.id === params.tab)
    ? (params.tab as SettingsTab)
    : "general";

  const visible = TABS.filter((tab) => canOpenSettingsPage(me, tab.id));

  const tab = visible.some((item) => item.id === requested) ? requested : visible[0]?.id;
  const wide = tab === "users" || tab === "roles";
  const group = visible.find((item) => item.id === tab)?.group;
  const siblings = visible.filter((item) => item.group === group);
  usePageTitle(
    !tab
      ? ["Settings"]
      : tab === requested
        ? [visible.find((item) => item.id === tab)?.label, "Settings"]
        : null,
  );

  if (!tab) {
    return (
      <AdminShell settings>
        <section className="min-w-0 flex-1 overflow-y-auto">
          <p className="px-5 py-8 text-muted sm:px-8">You don&apos;t have access to settings.</p>
        </section>
      </AdminShell>
    );
  }

  if (tab !== requested) return <Redirect to={visible[0]?.href ?? "/admin"} />;

  return (
    <AdminShell settings>
      <section className="min-w-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-7 px-5 py-7 sm:px-8 sm:py-10">
          <header className="flex max-w-4xl flex-col gap-4">
            <div>
              <h1 className="text-base font-semibold tracking-tight">Settings</h1>
              <p className="mt-1.5 text-muted">
                Control who can leave feedback and who can triage it.
              </p>
            </div>
            <nav aria-label="Settings categories" className="flex flex-wrap gap-0.5">
              {GROUPS.map((category) => {
                const first = visible.find((item) => item.group === category.id);
                if (!first) return null;
                return (
                  <TabLink
                    key={category.id}
                    href={first.href}
                    active={group === category.id}
                    icon={<category.icon width={14} height={14} />}
                    badge={category.id === "security" ? pendingApprovals : 0}
                  >
                    {category.label}
                  </TabLink>
                );
              })}
            </nav>
            {siblings.length > 1 && (
              <nav
                aria-label="Settings pages"
                className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-2xl bg-hover/50 p-1"
              >
                {siblings.map((item) => (
                  <TabLink
                    key={item.id}
                    href={item.href}
                    active={tab === item.id}
                    danger={item.id === "danger"}
                    icon={<item.icon width={14} height={14} />}
                    badge={item.id === "security" ? pendingApprovals : 0}
                  >
                    {item.label}
                  </TabLink>
                ))}
              </nav>
            )}
          </header>
          <div className={`flex flex-col ${wide ? "max-w-2xl" : "max-w-xl"}`}>
            {tab === "auth" ? (
              <AuthSettings />
            ) : tab === "captchas" ? (
              <CaptchaSettings />
            ) : tab === "workflow" ? (
              <WorkflowSettings />
            ) : tab === "branding" ? (
              <BrandingSettings />
            ) : tab === "icons" ? (
              <IconSettings />
            ) : tab === "links" ? (
              <LinkSettings />
            ) : tab === "tags" ? (
              <TagsSettings />
            ) : tab === "rules" ? (
              <RuleSettings />
            ) : tab === "board-access" ? (
              <BoardAccessSettings />
            ) : tab === "post-forms" ? (
              <BoardFormSettings />
            ) : tab === "community" ? (
              <CommunitySettings />
            ) : tab === "auto-replies" ? (
              <AutoReplySettings />
            ) : tab === "staff-page" ? (
              <StaffPageSettings />
            ) : tab === "analytics" ? (
              <AnalyticsSettings />
            ) : tab === "users" ? (
              <UsersSettings />
            ) : tab === "roles" ? (
              <RolesSettings />
            ) : tab === "bots" ? (
              <BotSettings />
            ) : tab === "api-keys" ? (
              <ApiKeysSettings />
            ) : tab === "notifications" ? (
              <NotificationSettings />
            ) : tab === "integrations" ? (
              <IntegrationSettings />
            ) : tab === "project-management" ? (
              <ProjectManagementSettings />
            ) : tab === "team" ? (
              <StaffSettings />
            ) : tab === "security" ? (
              <SecuritySettings />
            ) : tab === "health" ? (
              <HealthSettings />
            ) : tab === "audit" ? (
              <AuditSettings />
            ) : tab === "backups" ? (
              <BackupSettings />
            ) : tab === "updates" ? (
              <UpdateSettings />
            ) : tab === "maintenance" ? (
              <MaintenanceSettings />
            ) : tab === "danger" ? (
              <DangerSettings />
            ) : (
              <GeneralSettings />
            )}
          </div>
        </div>
      </section>
    </AdminShell>
  );
}

function TabLink({
  href,
  active,
  danger = false,
  icon,
  badge = 0,
  children,
}: {
  href: string;
  active: boolean;
  danger?: boolean;
  icon: ReactNode;
  badge?: number;
  children: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
        active
          ? "bg-surface text-fg shadow-(--shadow)"
          : danger
            ? "text-muted hover:bg-rose-500/10 hover:text-rose-500"
            : "text-muted hover:bg-hover/70 hover:text-fg"
      }`}
    >
      <span className={active ? "text-accent-text" : "opacity-70"}>{icon}</span>
      {children}
      {badge > 0 && (
        <span
          role="img"
          aria-label={`${badge} pending ${badge === 1 ? "approval" : "approvals"}`}
          className="ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white tabular-nums"
        >
          {badge}
        </span>
      )}
    </Link>
  );
}

function ApiKeyPermissionPicker({
  selected,
  accountPermissions,
  onChange,
  disabled = false,
}: {
  selected: Permission[];
  accountPermissions: Permission[];
  onChange: (permissions: Permission[]) => void;
  disabled?: boolean;
}) {
  const grantable = PERMISSIONS.filter((permission) => accountPermissions.includes(permission));
  const count = selected.filter((permission) => grantable.includes(permission)).length;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-faint tabular-nums">
          {count === 0 ? "No staff permissions" : `${count} of ${grantable.length} selected`}
        </span>
        <span className="flex gap-1">
          <button
            type="button"
            className="rounded-full px-2.5 py-1 text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
            disabled={disabled || count === grantable.length}
            onClick={() => onChange(grantable)}
          >
            Select all
          </button>
          <button
            type="button"
            className="rounded-full px-2.5 py-1 text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
            disabled={disabled || count === 0}
            onClick={() => onChange([])}
          >
            Clear
          </button>
        </span>
      </div>
      <div className="-mx-3 flex flex-col">
        {PERMISSIONS.map((permission) => {
          const allowed = accountPermissions.includes(permission);
          return (
            <Checkbox
              key={permission}
              className="w-[calc(100%+1.5rem)] rounded-xl px-3 py-2 transition-colors hover:bg-hover/50"
              checked={selected.includes(permission)}
              disabled={!allowed || disabled}
              onChange={(checked) =>
                onChange(
                  checked
                    ? [...selected, permission]
                    : selected.filter((item) => item !== permission),
                )
              }
            >
              <span className="flex flex-col">
                <span className="flex flex-wrap items-center gap-x-1.5">
                  <span>{PERMISSION_META[permission].label}</span>
                  {!allowed && <span className="text-[11px] text-faint">Not assigned</span>}
                </span>
                <span className="text-[12px] text-muted">
                  {PERMISSION_META[permission].description}
                </span>
              </span>
            </Checkbox>
          );
        })}
      </div>
    </div>
  );
}

const EXPIRING_SOON = 3 * 24 * 60 * 60;

function ApiKeysSettings() {
  const { data: keys, isLoading, error } = useApiKeys();
  const create = useCreateApiKey();
  const updateKey = useUpdateApiKey();
  const regenerate = useRegenerateApiKey();
  const revoke = useRevokeApiKey();
  const toast = useToast();
  const { data: me } = useMe();
  const [name, setName] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>([]);
  const [creationStep, setCreationStep] = useState<"name" | "permissions">("name");
  const [expiry, setExpiry] = useState<ApiKeyExpiry>("never");
  const [editingExpiry, setEditingExpiry] = useState<"keep" | ApiKeyExpiry>("keep");
  const [editingKeyId, setEditingKeyId] = useState<number | null>(null);
  const [editingPermissions, setEditingPermissions] = useState<Permission[]>([]);
  const [createdKey, setCreatedKey] = useState<{ name: string; value: string } | null>(null);
  const [allowedIps, setAllowedIps] = useState("");
  const [editingIps, setEditingIps] = useState("");
  const accountPermissions = me?.user?.permissions ?? [];
  const seeAll = can(me, "manage_settings");

  function continueToPermissions(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) setCreationStep("permissions");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      {
        name: name.trim(),
        permissions: selectedPermissions,
        expiry,
        allowedIps: ipLines(allowedIps),
      },
      {
        onSuccess: (result) => {
          setName("");
          setSelectedPermissions([]);
          setExpiry("never");
          setAllowedIps("");
          setCreationStep("name");
          setCreatedKey({ name: result.name, value: result.key });
          create.reset();
        },
        onError: (cause) => toast({ message: cause.message, tone: "error" }),
      },
    );
  }

  function startEditingPermissions(key: ApiKey) {
    setEditingKeyId(key.id);
    setEditingExpiry("keep");
    setEditingIps(key.allowedIps.join("\n"));
    setEditingPermissions(
      key.permissions.filter((permission) => accountPermissions.includes(permission)),
    );
  }

  function saveChanges(keyId: number) {
    updateKey.mutate(
      {
        id: keyId,
        permissions: editingPermissions,
        expiry: editingExpiry === "keep" ? undefined : editingExpiry,
        allowedIps: ipLines(editingIps),
      },
      {
        onSuccess: () => {
          setEditingKeyId(null);
          toast({ message: "API key updated." });
        },
        onError: (cause) => toast({ message: cause.message, tone: "error" }),
      },
    );
  }

  async function copyKey(value: string) {
    if (await copyText(value)) {
      toast({ message: "API key copied." });
    } else {
      toast({ message: "Could not copy the API key. Select and copy it manually.", tone: "error" });
    }
  }

  function regenerateKey(id: number, keyName: string) {
    if (!confirm(`Regenerate “${keyName}”? The current key stops working straight away.`)) return;
    regenerate.mutate(id, {
      onSuccess: (result) => {
        setCreatedKey({ name: result.name, value: result.key });
        regenerate.reset();
      },
      onError: (cause) => toast({ message: cause.message, tone: "error" }),
    });
  }

  function revokeKey(id: number, keyName: string) {
    if (!confirm(`Revoke “${keyName}”? Requests using this key will stop working.`)) return;
    revoke.mutate(id, {
      onSuccess: () => toast({ message: "API key revoked." }),
      onError: (cause) => toast({ message: cause.message, tone: "error" }),
    });
  }

  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">API keys</h2>
          <p className="mt-1 text-[12px] text-muted">
            Create keys to authenticate API requests to your workspace.
          </p>
        </div>
        <form
          onSubmit={creationStep === "name" ? continueToPermissions : submit}
          className="flex flex-col gap-4"
        >
          {creationStep === "name" ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className="input"
                aria-label="API key name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="Name your key, e.g. Website integration"
                autoComplete="off"
              />
              <button type="submit" className="btn-primary h-9 shrink-0" disabled={!name.trim()}>
                Continue
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <p className="text-[11px] text-faint">Step 2 of 2</p>
                <h3 className="text-[13px] font-medium">What can “{name.trim()}” do?</h3>
                <p className="text-[12px] text-muted">
                  Public API actions are always included. Add staff permissions only if this key
                  needs them. You can only grant what your own account has.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="px-1 text-[11px] text-muted">Expiration</span>
                <div className="sm:w-56">
                  <Select
                    label="Expiration"
                    value={expiry}
                    options={API_KEY_EXPIRIES.map((value) => ({
                      value,
                      label: API_KEY_EXPIRY_LABELS[value],
                    }))}
                    onChange={setExpiry}
                    disabled={create.isPending}
                  />
                </div>
              </div>
              <ApiKeyPermissionPicker
                selected={selectedPermissions}
                accountPermissions={accountPermissions}
                onChange={setSelectedPermissions}
                disabled={create.isPending}
              />
              <AllowedIpsField
                value={allowedIps}
                onChange={setAllowedIps}
                disabled={create.isPending}
              />
              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  className="btn-quiet h-9 px-3"
                  onClick={() => setCreationStep("name")}
                  disabled={create.isPending}
                >
                  Back
                </button>
                <button type="submit" className="btn-primary h-9" disabled={create.isPending}>
                  <Plus />
                  {create.isPending ? "Creating…" : "Create key"}
                </button>
              </div>
            </>
          )}
        </form>
        <ErrorText error={create.error} />
      </section>

      {createdKey && (
        <section
          key={createdKey.value}
          ref={scrollToCentre}
          className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4"
        >
          <div className="flex items-start gap-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="text-[13px] font-medium">{createdKey.name} is ready</h2>
              <p className="mt-1 text-[12px] text-muted">
                Copy it now and keep it somewhere safe. We only store a hash, so it can never be
                shown again.
              </p>
            </div>
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              onClick={() => setCreatedKey(null)}
            >
              Done
            </button>
          </div>
          <div className="flex min-w-0 items-center gap-2 rounded-xl bg-surface px-3 py-2">
            <code className="min-w-0 flex-1 overflow-x-auto text-[12px]">{createdKey.value}</code>
            <button
              type="button"
              className="btn-ghost h-7 px-2.5"
              onClick={() => void copyKey(createdKey.value)}
            >
              <Copy />
              Copy
            </button>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="flex items-baseline gap-2 text-[13px] font-medium">
            {seeAll ? "Workspace keys" : "Your keys"}
            {keys && keys.length > 0 && (
              <span className="text-[12px] text-faint tabular-nums">{keys.length}</span>
            )}
          </h2>
          <p className="mt-1 text-[12px] text-muted">
            {seeAll
              ? "Every key in the workspace, whoever created it. Secrets are never shown again."
              : "Revoke a key at any time to stop integrations from using it."}
          </p>
        </div>
        {isLoading ? (
          <p className="py-4 text-[12px] text-muted">Loading API keys…</p>
        ) : !keys ? (
          <ErrorText error={error} />
        ) : keys.length ? (
          <ul className="-mx-3 flex flex-col">
            {keys.map((key) => (
              <li
                key={key.id}
                className="flex min-w-0 flex-col gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-hover/40"
              >
                <div className="flex min-w-0 flex-wrap items-start gap-3 sm:flex-nowrap">
                  <span className="pt-0.5">
                    <Avatar name={key.createdBy.name} src={key.createdBy.avatarUrl} size="md" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate text-[13px] font-medium">{key.name}</span>
                      {key.expired ? (
                        <span className="chip h-5 bg-rose-500/10 px-2 text-[10px] text-rose-500">
                          Expired
                        </span>
                      ) : (
                        key.expiresAt !== null &&
                        key.expiresAt - Date.now() / 1000 < EXPIRING_SOON && (
                          <span className="chip h-5 bg-amber-500/10 px-2 text-[10px] text-amber-500">
                            Expires soon
                          </span>
                        )
                      )}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {key.ownerId === me?.user?.id ? "You" : key.createdBy.name}
                      <span className="text-faint">
                        {" "}
                        · created{" "}
                        <span title={longDate(key.createdAt)}>{timeAgo(key.createdAt)}</span>
                        {" · "}
                        {key.lastUsedAt === null ? (
                          "never used"
                        ) : (
                          <span title={dateTimeLabel(key.lastUsedAt)}>
                            used {timeAgo(key.lastUsedAt)}
                          </span>
                        )}
                        {" · "}
                        {key.expiresAt === null ? (
                          "never expires"
                        ) : (
                          <span title={dateTimeLabel(key.expiresAt)}>
                            {key.expired ? "expired " : "expires "}
                            {timeAgo(key.expiresAt)}
                          </span>
                        )}
                        {key.lastModifiedAt > key.createdAt && (
                          <>
                            {" · edited "}
                            <span title={longDate(key.lastModifiedAt)}>
                              {timeAgo(key.lastModifiedAt)}
                            </span>
                          </>
                        )}
                      </span>
                    </p>
                    <p className="mt-1.5 flex flex-wrap gap-1">
                      {key.permissions.length > 0 ? (
                        key.permissions.map((permission) => (
                          <span key={permission} className="chip h-5 px-2 text-[10px]">
                            {PERMISSION_META[permission].label}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-faint">No additional permissions</span>
                      )}
                    </p>
                    {key.allowedIps.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-faint">
                        Only from {key.allowedIps.join(", ")}
                      </p>
                    )}
                  </div>
                  <div className="flex w-full shrink-0 items-center gap-1 pl-9 sm:w-auto sm:pl-0">
                    {key.ownerId === me?.user?.id && (
                      <button
                        type="button"
                        className="btn-quiet h-7 px-2.5"
                        aria-expanded={editingKeyId === key.id}
                        onClick={() =>
                          editingKeyId === key.id
                            ? setEditingKeyId(null)
                            : startEditingPermissions(key)
                        }
                      >
                        {editingKeyId === key.id ? "Cancel" : "Edit"}
                      </button>
                    )}
                    {key.ownerId === me?.user?.id && !key.expired && (
                      <button
                        type="button"
                        className="btn-quiet h-7 px-2.5"
                        disabled={regenerate.isPending}
                        onClick={() => regenerateKey(key.id, key.name)}
                      >
                        Regenerate
                      </button>
                    )}
                    {key.canRevoke && (
                      <button
                        type="button"
                        className="btn-quiet h-7 px-2.5 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
                        disabled={revoke.isPending}
                        onClick={() => revokeKey(key.id, key.name)}
                      >
                        <Trash />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
                {editingKeyId === key.id && (
                  <div className="flex flex-col gap-3 pl-11">
                    <div>
                      <h3 className="text-[13px] font-medium">Edit key</h3>
                      <p className="mt-1 text-[12px] text-muted">
                        Only permissions assigned to your account can be granted. Unavailable
                        permissions won&apos;t be retained when saved.
                      </p>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <span className="px-1 text-[11px] text-muted">Expiration</span>
                      <div className="sm:w-56">
                        <Select
                          label="Expiration"
                          value={editingExpiry}
                          options={[
                            { value: "keep" as const, label: "Keep current" },
                            ...API_KEY_EXPIRIES.map((value) => ({
                              value,
                              label:
                                value === "never"
                                  ? API_KEY_EXPIRY_LABELS[value]
                                  : `Expire in ${API_KEY_EXPIRY_LABELS[value]}`,
                            })),
                          ]}
                          onChange={setEditingExpiry}
                          disabled={updateKey.isPending}
                        />
                      </div>
                    </div>
                    <ApiKeyPermissionPicker
                      selected={editingPermissions}
                      accountPermissions={accountPermissions}
                      onChange={setEditingPermissions}
                      disabled={updateKey.isPending}
                    />
                    <AllowedIpsField
                      value={editingIps}
                      onChange={setEditingIps}
                      disabled={updateKey.isPending}
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn-primary h-8 px-3"
                        disabled={updateKey.isPending}
                        onClick={() => saveChanges(key.id)}
                      >
                        {updateKey.isPending ? "Saving…" : "Save changes"}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl bg-hover/60 px-4 py-8 text-center text-[12px] text-muted">
            No API keys yet, create one above.
          </p>
        )}
        <ErrorText error={revoke.error} />
      </section>
    </div>
  );
}

function normalizeHex(input: string): string | null {
  const value = input.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(value) ? `#${value.toLowerCase()}` : null;
}

function CustomAccent({
  value,
  disabled,
  onSelect,
}: {
  value: string;
  disabled?: boolean;
  onSelect: (accent: string) => void;
}) {
  const presetHex = ACCENTS.find((color) => color.id === value)?.hex ?? "#ff2b87";
  const selected = isHexColor(value);
  const [hex, setHex] = useState(selected ? value : presetHex);

  useEffect(() => {
    setHex(
      isHexColor(value) ? value : (ACCENTS.find((color) => color.id === value)?.hex ?? "#ff2b87"),
    );
  }, [value]);

  const normalized = normalizeHex(hex);

  function apply() {
    if (normalized && normalized !== value) onSelect(normalized);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label
        className={`relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border p-0.5 transition-colors ${
          selected ? "border-accent" : "border-line hover:border-muted"
        }`}
        style={
          selected
            ? { boxShadow: "0 0 0 2px var(--surface), 0 0 0 3.5px var(--accent)" }
            : undefined
        }
      >
        <input
          type="color"
          value={normalized ?? presetHex}
          onChange={(e) => setHex(e.target.value)}
          disabled={disabled}
          className="size-full cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
        />
        <span className="sr-only">Pick a custom accent colour</span>
      </label>
      <span className="w-28">
        <input
          className="input h-8 font-mono text-[12px]"
          value={hex}
          maxLength={7}
          disabled={disabled}
          spellCheck={false}
          aria-label="Custom hex colour"
          placeholder="#ff2b87"
          onChange={(e) => setHex(e.target.value.replace(/[^#0-9a-fA-F]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
        />
      </span>
      <button
        type="button"
        className={`h-8 rounded-full px-3 text-[13px] transition-colors ${
          selected
            ? "bg-surface font-medium text-fg shadow-(--shadow)"
            : "bg-hover text-fg hover:bg-line"
        }`}
        disabled={disabled || !normalized || normalized === value}
        onClick={apply}
      >
        Custom
      </button>
    </div>
  );
}

type BrandingImage = "logoUrl" | "logoDarkUrl" | "faviconUrl" | "shareImageUrl";

function ImageSlot({
  label,
  value,
  fallback,
  field,
  preview,
  template,
}: {
  label: string;
  value: string | null | undefined;
  fallback: string;
  field: BrandingImage;
  preview: (src: string) => ReactNode;
  template?: string;
}) {
  const save = useSaveBranding();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function pick(file: File) {
    setBusy(true);
    setError(null);
    try {
      const url = await uploadImage(file);
      save.mutate({ [field]: url }, { onError: setError });
    } catch (err) {
      setError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {preview(value || fallback)}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-[12px] text-muted">{label}</span>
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
            className="btn-quiet h-7 px-2.5"
            disabled={busy || save.isPending}
            onClick={() => input.current?.click()}
          >
            {busy ? "Uploading…" : value ? "Change" : "Add"}
          </button>
          {value && (
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={save.isPending}
              onClick={() => save.mutate({ [field]: "" })}
            >
              Use default
            </button>
          )}
          {template && (
            <a href={template} className="btn-quiet inline-flex h-7 items-center px-2.5" download>
              Download template
            </a>
          )}
        </div>
        <ErrorText error={error ?? save.error ?? null} />
      </div>
    </div>
  );
}

function logoWell(well: string) {
  return (src: string) => (
    <span
      className={`inline-flex h-12 min-w-16 items-center justify-center rounded-xl px-3 ${well}`}
    >
      <img src={src} alt="" className="h-6 w-auto max-w-28 object-contain" />
    </span>
  );
}

function SiteDetails() {
  const { data } = useSettings();
  const save = useSaveBranding();
  const [name, setName] = useState(data?.siteName ?? "");
  const [description, setDescription] = useState(data?.siteDescription ?? "");
  const [saved, setSaved] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      { siteName: name, siteDescription: description },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Name and description">
        Shown in the browser tab, search results, and link previews. Leave them empty to use the
        UserCue defaults.
      </SectionHead>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={SITE_LIMITS.name}
          placeholder={SITE_DEFAULTS.name}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Description</span>
        <textarea
          className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={SITE_LIMITS.description}
          placeholder={SITE_DEFAULTS.description}
          rows={3}
        />
      </label>
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {saved && !save.error ? (
            <>
              <Check width={12} height={12} />
              Saved
            </>
          ) : (
            "Save"
          )}
        </button>
      </div>
    </form>
  );
}

function BrandingSettings() {
  const { data, isLoading, error } = useSettings();
  const save = useSaveBranding();

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  const siteName = data.siteName || SITE_DEFAULTS.name;

  return (
    <div className="flex flex-col gap-10">
      <SiteDetails />

      <section className="flex flex-col gap-3">
        <SectionHead title="Logo">
          The mark in the header, next to Feedback and Roadmap. Add one for light mode and one for
          dark. If dark is empty, the light image is used. PNG, JPEG, or SVG.
        </SectionHead>
        <ImageSlot
          label="Light"
          value={data.logoUrl}
          fallback={data.logoDarkUrl || "/usercue.svg"}
          field="logoUrl"
          preview={logoWell("bg-[#fffaf3]")}
        />
        <ImageSlot
          label="Dark"
          value={data.logoDarkUrl}
          fallback={data.logoUrl || "/usercue.svg"}
          field="logoDarkUrl"
          preview={logoWell("bg-[#050403]")}
        />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Browser icon">
          The small icon in the browser tab and bookmarks. Use a square image. SVG or PNG works
          best.
        </SectionHead>
        <ImageSlot
          label="Icon"
          value={data.faviconUrl}
          fallback={SITE_DEFAULTS.faviconUrl}
          field="faviconUrl"
          preview={(src) => (
            <span className="inline-flex h-12 w-40 items-center gap-2 rounded-xl bg-hover px-3">
              <img src={src} alt="" className="size-4 shrink-0 object-contain" />
              <span className="truncate text-[12px]">{siteName}</span>
            </span>
          )}
        />
      </section>

      <AppIconSettings />

      <section className="flex flex-col gap-3">
        <SectionHead title="Link preview">
          The image shown when someone shares a link to the board in chat or on social media. Posts
          get their own card. Changelog updates can set a custom image, or use an automatic card.
          1200 by 630 works best. You can edit the template and export it as PNG or JPEG.
        </SectionHead>
        <ImageSlot
          label="Image"
          value={data.shareImageUrl}
          fallback={SITE_DEFAULTS.shareImageUrl}
          field="shareImageUrl"
          template="/link-preview-template.svg"
          preview={(src) => (
            <span className="inline-flex aspect-[1200/630] w-40 overflow-hidden rounded-xl bg-hover">
              <img src={src} alt="" className="size-full object-cover" />
            </span>
          )}
        />
        <PostCardTemplate />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHead title="Workspace palette">
          Give your workspace a calm wash of colour, from backgrounds and cards to borders, buttons,
          and links. Each palette adapts to light and dark mode. Pink is the UserCue default.
        </SectionHead>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((color) => {
            const selected = data.accent === color.id;
            return (
              <button
                key={color.id}
                type="button"
                aria-pressed={selected}
                disabled={save.isPending}
                onClick={() => save.mutate({ accent: color.id })}
                className={`inline-flex h-8 items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[13px] transition-colors ${
                  selected
                    ? "bg-surface font-medium text-fg shadow-(--shadow)"
                    : "text-muted hover:bg-hover hover:text-fg"
                }`}
              >
                <span
                  className="size-5 rounded-full transition-shadow duration-500"
                  style={{
                    background: color.hex,
                    boxShadow: selected
                      ? `0 0 0 2px var(--surface), 0 0 0 3.5px ${color.hex}`
                      : undefined,
                  }}
                />
                {color.label}
              </button>
            );
          })}
        </div>
        <CustomAccent
          value={data.accent}
          disabled={save.isPending}
          onSelect={(accent) => save.mutate({ accent })}
        />
        <ErrorText error={save.error} />
      </section>

      <SeasonalThemeSettings />

      <ErrorPageSettings />

      <CustomCssSettings />

      <BrandingVisibility />
    </div>
  );
}

function AuthSettings() {
  const { data: providers, isLoading } = useProviders();
  const { data: settings } = useSettings();
  const save = useSaveSettings();

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <Checkbox
          checked={settings?.oauthOnly ?? false}
          disabled={save.isPending}
          onChange={async (checked) => {
            if (await confirmChange(passwordSignInChange(checked))) {
              save.mutate({ oauthOnly: checked });
            }
          }}
        >
          Require a connected account. Email and password stay off the login page.
        </Checkbox>
        <p className="pl-7 text-[12px] leading-5 text-muted">
          Link a method to your own account before you turn this on. Password sign-in stops for
          everyone, including staff.
        </p>
        <ErrorText error={save.error} />
      </div>
      <p className="text-[12px] text-muted">
        Client secrets are hashed and encrypted at rest. The raw key is never shown again.
      </p>
      {providers?.map((provider) => (
        <ProviderCard
          key={provider.id}
          provider={provider}
          last={isLastSignInMethod(settings?.oauthOnly ?? false, providers, provider.id)}
        />
      ))}
      {!isLoading && !providers?.length && (
        <p className="text-muted">No authentication providers are available.</p>
      )}
      <AppSignInSettings />
    </div>
  );
}

function ProviderCard({ provider, last }: { provider: AuthProvider; last: boolean }) {
  const save = useSaveProvider(provider.id);
  const remove = useDeleteProvider(provider.id);
  const toast = useToast();
  const [clientId, setClientId] = useState(provider.clientId);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(provider.enabled);
  const [allowSignup, setAllowSignup] = useState(provider.allowSignup);

  useEffect(() => {
    setClientId(provider.clientId);
    setSecret("");
    setEnabled(provider.enabled);
    setAllowSignup(provider.allowSignup);
  }, [provider]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ask = providerChange(provider.label, provider.enabled, enabled, last);
    if (!(await confirmChange(ask))) return;
    save.mutate(
      {
        clientId,
        secret: secret.trim() || undefined,
        enabled,
        allowSignup,
      },
      { onSuccess: () => toast({ message: `${provider.label} sign-in saved.` }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-7 items-center justify-center text-fg">
          <ProviderIcon id={provider.id} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-medium">{provider.label}</h2>
          <p className="text-[11px] text-faint">
            {provider.configured
              ? enabled
                ? "Enabled"
                : "Saved, currently off"
              : "Not configured"}
          </p>
        </div>
        <a
          href={provider.console}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-fg"
        >
          Console
          <ArrowUpRight className="size-3 opacity-60" />
        </a>
      </div>

      {provider.hint && <p className="text-[12px] leading-5 text-muted">{provider.hint}</p>}

      <CopyField label={`Paste this into ${provider.redirectField}`} value={provider.redirectUrl} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Client ID</span>
          <input
            className="input"
            type="password"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Client secret</span>
          <input
            className="input"
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            placeholder={
              provider.configured ? "Leave blank to keep the current secret" : "Client secret"
            }
            required={!provider.configured}
          />
        </label>
      </div>

      <Checkbox checked={enabled} onChange={setEnabled}>
        Enable this method
      </Checkbox>
      <Checkbox checked={allowSignup} onChange={setAllowSignup}>
        <span className="text-muted">
          Allow new team accounts from {provider.label}. Leave off unless anyone with this login
          should join the dashboard.
        </span>
      </Checkbox>

      <div className="flex items-center gap-2">
        <ErrorText error={save.error ?? remove.error} />
        <div className="flex-1" />
        {provider.configured && (
          <button
            type="button"
            className="btn-quiet"
            disabled={remove.isPending}
            onClick={async () => {
              if (await confirmChange(providerRemoval(provider.label, last))) remove.mutate();
            }}
          >
            Remove
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          {provider.configured ? "Save" : "Add"}
        </button>
      </div>
    </form>
  );
}

function UsersSettings() {
  const { data: me } = useMe();
  const { data, isLoading, error } = useWorkspaceUsers();
  const { data: roles } = useRoles();
  const update = useUpdateWorkspaceUser();
  const remove = useDeleteWorkspaceUser();
  const clearBio = useClearUserBio();
  const resetLink = useResetLink();
  const toast = useToast();
  const [reset, setReset] = useState<{ name: string; url: string | null }>();
  const [search, setSearch] = useState("");
  const [warning, setWarning] = useState<{ id: number; name: string; view: "warn" | "history" }>();
  const canWarn = can(me, "warn_users");

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  const shown = filterUsers(data.users, search);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-[13px] font-medium">Registered users</h2>
        <p className="mt-1 text-[12px] text-muted">
          Suspend someone to stop posts and comments. Deleting an account signs them out.
        </p>
      </div>

      {reset && (
        <div className="flex flex-col gap-2 rounded-xl bg-hover/60 px-4 py-3">
          {reset.url ? (
            <>
              <CopyField label={`One-time reset link for ${reset.name}`} value={reset.url} />
              <p className="px-1 text-[11px] text-muted">
                Send it to them privately. It works once, for one hour.
              </p>
            </>
          ) : (
            <p className="text-[13px]">We emailed {reset.name} a link to reset their password.</p>
          )}
          <button
            type="button"
            className="btn-quiet h-7 self-start px-2.5"
            onClick={() => setReset(undefined)}
          >
            Done
          </button>
        </div>
      )}

      {data.users.length === 0 && (
        <p className="text-[13px] text-muted">No registered users yet.</p>
      )}

      {data.users.length > 0 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            className="input pl-8"
            type="search"
            aria-label="Search users"
            placeholder="Search by name or email…"
            value={search}
            maxLength={200}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      {data.users.length > 0 && shown.length === 0 && (
        <p className="text-[13px] text-muted">No users match “{search.trim()}”.</p>
      )}

      {shown.length > 0 && (
        <ul className="card">
          {shown.map((person) => {
            const self = person.id === me?.user?.id;
            const primary = person.id === data.primaryOwnerId;
            const protectedCoOwner = person.coOwner && me?.user?.id !== data.primaryOwnerId;
            const locked = self || primary || protectedCoOwner;
            return (
              <li
                key={person.id}
                className={`flex items-center gap-3 border-b px-3.5 py-3 last:border-0 ${
                  person.suspended ? "opacity-70" : ""
                }`}
              >
                <Avatar name={person.name} src={person.avatarUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-[13px] font-medium">{person.name}</span>
                    {self && (
                      <span className="inline-flex h-4 items-center rounded-full bg-hover px-1.5 text-[10px] font-medium text-muted">
                        You
                      </span>
                    )}
                    {primary && (
                      <span className="inline-flex h-4 items-center rounded-full bg-accent-soft px-1.5 text-[10px] font-medium text-accent-text">
                        Primary owner
                      </span>
                    )}
                    {person.coOwner && (
                      <span className="inline-flex h-4 items-center rounded-full bg-accent-soft px-1.5 text-[10px] font-medium text-accent-text">
                        Co-owner
                      </span>
                    )}
                    {person.suspended && (
                      <span className="inline-flex h-4 items-center rounded-full bg-rose-500/10 px-1.5 text-[10px] font-medium text-rose-500">
                        Suspended
                      </span>
                    )}
                    {canWarn && Boolean(person.warnings) && (
                      <button
                        type="button"
                        className="inline-flex h-4 items-center rounded-full bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
                        title={`See ${person.name}'s warnings`}
                        onClick={() =>
                          setWarning({ id: person.id, name: person.name, view: "history" })
                        }
                      >
                        {person.warnings === 1 ? "1 warning" : `${person.warnings} warnings`}
                      </button>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-faint">{person.email}</p>
                  {person.bio && (
                    <p className="mt-1 line-clamp-2 text-[12px] leading-4 break-words text-muted">
                      {person.bio}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <RolePicker
                    name={person.name}
                    current={person.roles}
                    roles={roles?.roles ?? []}
                    busy={update.isPending}
                    disabled={locked || !can(me, "manage_roles")}
                    onChange={async (roleIds) => {
                      const ask = userRoleRemoval(
                        person.name,
                        person.roles.map((role) => role.id),
                        roleIds,
                        (id) => roles?.roles.find((role) => role.id === id)?.name ?? "Unknown",
                      );
                      if (!(await confirmChange(ask))) return;
                      update.mutate(
                        { id: person.id, roleIds },
                        {
                          onSuccess: (result) => {
                            if (result.pending) {
                              toast({ message: "Sent to an owner for approval." });
                            }
                          },
                        },
                      );
                    }}
                  />
                  {!locked && (
                    <UserMore
                      name={person.name}
                      suspended={person.suspended}
                      hasBio={Boolean(person.bio)}
                      busy={
                        update.isPending ||
                        remove.isPending ||
                        resetLink.isPending ||
                        clearBio.isPending
                      }
                      onClearBio={() => {
                        if (
                          confirm(`Clear ${person.name}'s bio? They can write a new one later.`)
                        ) {
                          clearBio.mutate(person.id);
                        }
                      }}
                      onResetLink={() =>
                        resetLink.mutate(person.id, {
                          onSuccess: (result) => setReset({ name: person.name, url: result.url }),
                        })
                      }
                      onWarn={
                        canWarn
                          ? () => setWarning({ id: person.id, name: person.name, view: "warn" })
                          : undefined
                      }
                      onWarnings={
                        canWarn
                          ? () => setWarning({ id: person.id, name: person.name, view: "history" })
                          : undefined
                      }
                      onSuspend={async () => {
                        const suspended = !person.suspended;
                        if (await confirmChange(suspendChange(person.name, suspended))) {
                          update.mutate({ id: person.id, suspended });
                        }
                      }}
                      onDelete={async () => {
                        if (await confirmChange(userDeletion(person.name))) {
                          remove.mutate(person.id);
                        }
                      }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ErrorText error={update.error ?? remove.error ?? resetLink.error ?? clearBio.error} />
      {warning?.view === "warn" && (
        <WarnDialog userId={warning.id} name={warning.name} onClose={() => setWarning(undefined)} />
      )}
      {warning?.view === "history" && (
        <WarningHistory
          userId={warning.id}
          name={warning.name}
          onWarn={() => setWarning({ ...warning, view: "warn" })}
          onClose={() => setWarning(undefined)}
        />
      )}
    </div>
  );
}

function Menu({
  align = "right",
  trigger,
  children,
}: {
  align?: "left" | "right";
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      if (ref.current?.contains(document.activeElement)) {
        ref.current.querySelector<HTMLElement>("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      {trigger(open, () => setOpen((value) => !value))}
      {open && (
        <div
          role="menu"
          className={`absolute z-30 mt-2 min-w-48 origin-top animate-rise overflow-hidden rounded-xl bg-raised shadow-[var(--shadow-pop)] ${
            align === "right" ? "right-0 origin-top-right" : "left-0 origin-top-left"
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function RoleIcon({ src, size = "sm" }: { src?: string | null; size?: "sm" | "md" }) {
  const box = size === "md" ? "size-5" : "size-4";
  if (!src) return null;
  return <img src={src} alt="" className={`${box} shrink-0 object-contain`} />;
}

function RolePicker({
  name,
  current,
  roles,
  disabled,
  busy,
  onChange,
}: {
  name: string;
  current: { id: number; name: string; iconUrl: string | null }[];
  roles: { id: number; name: string; iconUrl: string | null }[];
  disabled?: boolean;
  busy?: boolean;
  onChange: (roleIds: number[]) => void;
}) {
  const first = current[0];
  const label = first
    ? current.length > 1
      ? `${first.name} +${current.length - 1}`
      : first.name
    : "No role";
  const selected = new Set(current.map((role) => role.id));
  const chip = (
    <span className="inline-flex h-7 max-w-52 items-center gap-1.5 rounded-full bg-hover px-2.5 text-[12px] text-muted">
      <RoleStack roles={current} size="md" />
      <span className="min-w-0 truncate">{label}</span>
      {!disabled && <ChevronDown width={11} height={11} className="shrink-0 opacity-70" />}
    </span>
  );

  if (disabled || roles.length === 0) {
    return (
      <span
        className={disabled ? "opacity-60" : undefined}
        aria-label={`Roles for ${name}`}
        title={current.map((role) => role.name).join(", ")}
      >
        {chip}
      </span>
    );
  }

  return (
    <Menu
      trigger={(open, toggle) => (
        <button
          type="button"
          className={`rounded-full outline-none transition-colors ${
            open ? "bg-line text-fg" : "hover:bg-hover"
          }`}
          aria-label={`Roles for ${name}`}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={toggle}
        >
          {chip}
        </button>
      )}
    >
      {() => (
        <div className="px-2.5 pt-2.5 pb-2">
          <p className="px-2 pb-1.5 text-[10px] font-medium tracking-wide text-faint uppercase">
            Roles
          </p>
          <div className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
            {roles.map((role) => {
              const on = selected.has(role.id);
              const onlyOne = on && selected.size === 1;
              return (
                <button
                  key={role.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  disabled={onlyOne || busy}
                  title={onlyOne ? "Everyone needs at least one role" : undefined}
                  className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors disabled:cursor-default ${
                    on ? "bg-fg/[0.06] text-fg" : "text-fg/75 hover:bg-fg/[0.06] hover:text-fg"
                  }`}
                  onClick={() =>
                    onChange(
                      on ? [...selected].filter((id) => id !== role.id) : [...selected, role.id],
                    )
                  }
                >
                  <RoleIcon src={role.iconUrl} size="md" />
                  <span className="min-w-0 flex-1 truncate text-left">{role.name}</span>
                  {on && <Check width={12} height={12} className="shrink-0 text-fg" />}
                </button>
              );
            })}
          </div>
          <p className="px-2 pt-2 text-[11px] text-faint">
            <SettingsText text="Permissions from every role add up. Roles are ranked in Settings, Roles." />
          </p>
        </div>
      )}
    </Menu>
  );
}

function UserMore({
  name,
  suspended,
  hasBio,
  busy,
  onResetLink,
  onClearBio,
  onWarn,
  onWarnings,
  onSuspend,
  onDelete,
}: {
  name: string;
  suspended: boolean;
  hasBio: boolean;
  busy?: boolean;
  onResetLink: () => void;
  onClearBio: () => void;
  onWarn?: () => void;
  onWarnings?: () => void;
  onSuspend: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu
      trigger={(open, toggle) => (
        <button
          type="button"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg"
          aria-label={`Actions for ${name}`}
          aria-expanded={open}
          aria-haspopup="menu"
          disabled={busy}
          onClick={toggle}
        >
          <More />
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-0.5 p-2">
          {onWarn && (
            <button
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded-lg px-2.5 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg"
              onClick={() => {
                close();
                onWarn();
              }}
            >
              Warn
            </button>
          )}
          {onWarnings && (
            <button
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded-lg px-2.5 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg"
              onClick={() => {
                close();
                onWarnings();
              }}
            >
              Warning history
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center rounded-lg px-2.5 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg"
            onClick={() => {
              close();
              onSuspend();
            }}
          >
            {suspended ? "Restore" : "Suspend"}
          </button>
          {!suspended && (
            <button
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded-lg px-2.5 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg"
              onClick={() => {
                close();
                onResetLink();
              }}
            >
              Reset password
            </button>
          )}
          {hasBio && (
            <button
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded-lg px-2.5 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg"
              onClick={() => {
                close();
                onClearBio();
              }}
            >
              Clear bio
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[13px] text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
            onClick={() => {
              close();
              onDelete();
            }}
          >
            <Trash width={14} height={14} />
            Delete
          </button>
        </div>
      )}
    </Menu>
  );
}

function RolesSettings() {
  const { data, isLoading, error } = useRoles();
  const create = useCreateRole();
  const update = useUpdateRole();
  const remove = useDeleteRole();
  const reorder = useReorderRoles();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState<Permission[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  function submitCreate(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { name, permissions: creating },
      {
        onSuccess: () => {
          setName("");
          setCreating([]);
        },
      },
    );
  }

  function toggle(role: { id: number; name: string }) {
    if (editing === role.id) {
      setEditing(null);
      return;
    }
    setEditing(role.id);
    setDraft(role.name);
  }

  function submitRename(e: FormEvent) {
    e.preventDefault();
    const role = data?.roles.find((item) => item.id === editing);
    const next = draft.trim();
    if (!role || !next || next === role.name) return;
    update.mutate({ id: role.id, name: next });
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-[13px] font-medium">Roles</h2>
          <p className="mt-1 text-[12px] text-muted">
            Roles decide who can open the workspace and what they can change.
          </p>
        </div>

        <ul className="flex flex-col gap-4">
          {data.roles.map((role, index) => {
            const open = editing === role.id;
            const deleteBlocked =
              role.userCount > 0 ? "Reassign this role's users before deleting it." : undefined;
            return (
              <li key={role.id} className="flex flex-col gap-3 border-b pb-4 last:border-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label={`Move ${role.name} up`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === 0 || reorder.isPending}
                      onClick={() => moveItem(data.roles, index, -1, (ids) => reorder.mutate(ids))}
                    >
                      <ChevronDown width={12} height={12} className="rotate-180" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${role.name} down`}
                      className="inline-flex size-4 items-center justify-center text-faint hover:text-fg disabled:opacity-30"
                      disabled={index === data.roles.length - 1 || reorder.isPending}
                      onClick={() => moveItem(data.roles, index, 1, (ids) => reorder.mutate(ids))}
                    >
                      <ChevronDown width={12} height={12} />
                    </button>
                  </div>
                  <RoleIconPreview iconUrl={role.iconUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium">{role.name}</p>
                    <p className="text-[11px] text-faint">
                      {role.userCount} {role.userCount === 1 ? "user" : "users"}
                      {role.locked ? " · Permissions locked" : ""}
                    </p>
                  </div>
                  <RoleIconControl
                    role={role}
                    disabled={update.isPending}
                    onChange={(iconUrl) => update.mutate({ id: role.id, iconUrl })}
                  />
                  <button
                    type="button"
                    className="btn-quiet h-7 px-2.5"
                    onClick={() => toggle(role)}
                  >
                    {open ? "Close" : "Edit"}
                  </button>
                  {!role.locked && (
                    <span className="flex" title={deleteBlocked}>
                      <button
                        type="button"
                        className="btn-quiet h-7 px-2.5"
                        disabled={remove.isPending || Boolean(deleteBlocked)}
                        title={deleteBlocked}
                        onClick={() => {
                          if (confirm(`Delete the ${role.name} role?`)) remove.mutate(role.id);
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  )}
                </div>
                {open && (
                  <div className="flex flex-col gap-4">
                    <form onSubmit={submitRename} className="flex flex-wrap items-center gap-2">
                      <input
                        className="input h-8 max-w-[16rem] flex-1"
                        aria-label="Role name"
                        value={draft}
                        maxLength={40}
                        required
                        onChange={(e) => setDraft(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="btn-quiet h-7 px-2.5"
                        disabled={update.isPending || !draft.trim() || draft.trim() === role.name}
                      >
                        Rename
                      </button>
                    </form>
                    <RolePermissions
                      catalog={data.catalog}
                      selected={role.permissions}
                      disabled={role.locked || update.isPending}
                      onChange={async (permissions) => {
                        const ask = permissionRemoval(
                          role,
                          role.permissions,
                          permissions,
                          (id) => data.catalog.find((item) => item.id === id)?.label ?? id,
                        );
                        if (await confirmChange(ask)) update.mutate({ id: role.id, permissions });
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <ErrorText error={update.error ?? remove.error ?? reorder.error} />
      </section>

      <form onSubmit={submitCreate} className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">New role</h2>
          <p className="mt-1 text-[12px] text-muted">Name it, pick permissions, then create it.</p>
        </div>
        <input
          className="input"
          aria-label="New role name"
          placeholder="Role name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          required
        />
        <RolePermissions catalog={data.catalog} selected={creating} onChange={setCreating} />
        <div className="flex items-center gap-2">
          <ErrorText error={create.error} />
          <div className="flex-1" />
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            Create role
          </button>
        </div>
      </form>
    </div>
  );
}

function RoleIconPreview({ iconUrl }: { iconUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  if (!iconUrl || failed) {
    return (
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-hover text-[11px] text-faint">
        —
      </span>
    );
  }
  return (
    <img
      src={iconUrl}
      alt=""
      onError={() => setFailed(true)}
      className="size-7 shrink-0 rounded-full object-cover"
    />
  );
}

function RoleIconControl({
  role,
  disabled,
  onChange,
}: {
  role: { name: string; iconUrl: string | null };
  disabled?: boolean;
  onChange: (iconUrl: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const addIcon = useAddCustomIcon();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  function choose(iconUrl: string) {
    onChange(iconUrl);
    setPicking(false);
  }

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const name = file.name.replace(/\.[^.]+$/, "").trim() || role.name;
      const icon = await addIcon.mutateAsync({
        name: name.slice(0, CUSTOM_ICON_LIMITS.name),
        url: await uploadImage(file),
      });
      choose(icon.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : UPLOAD_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn-quiet h-7 px-2.5"
        aria-expanded={picking}
        disabled={disabled || busy}
        onClick={() => {
          setPicking(!picking);
          setError(null);
        }}
      >
        {busy ? "Uploading…" : role.iconUrl ? "Change icon" : "Add icon"}
      </button>
      {picking && (
        <div className="order-last flex basis-full flex-col gap-3 pl-11">
          <CustomIconChoices selected={role.iconUrl} onPick={choose} />
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={disabled || busy}
              onClick={() => input.current?.click()}
            >
              Upload image
            </button>
            {role.iconUrl && (
              <button
                type="button"
                className="btn-quiet h-7 px-2.5"
                disabled={disabled || busy}
                onClick={() => choose("")}
              >
                Remove icon
              </button>
            )}
            <ErrorText error={error ? new Error(error) : null} />
          </div>
        </div>
      )}
    </>
  );
}

function RolePermissions({
  catalog,
  selected,
  disabled,
  onChange,
}: {
  catalog: { id: Permission; label: string; description: string }[];
  selected: Permission[];
  disabled?: boolean;
  onChange: (permissions: Permission[]) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      {PERMISSION_GROUPS.map((group) => {
        const items = catalog.filter((item) => PERMISSION_META[item.id]?.group === group);
        if (!items.length) return null;
        return (
          <fieldset key={group} className="flex flex-col gap-2.5">
            <legend className="mb-2 text-[11px] font-medium tracking-[0.12em] text-faint uppercase">
              {group}
            </legend>
            {items.map((item) => (
              <Checkbox
                key={item.id}
                checked={selected.includes(item.id)}
                disabled={disabled}
                onChange={(checked) =>
                  onChange(
                    checked
                      ? [...selected, item.id]
                      : selected.filter((permission) => permission !== item.id),
                  )
                }
              >
                <span className="flex flex-col">
                  <span>{item.label}</span>
                  <span className="text-[12px] text-muted">{item.description}</span>
                </span>
              </Checkbox>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

function TagsSettings() {
  const { data: me } = useMe();
  const canSettings = can(me, "manage_settings");
  const { data: settings } = useSettings(canSettings);
  const save = useSaveSettings();
  const { data: tags, isLoading, error: tagsError } = useTags();
  const noTags = tags?.length === 0;
  const create = useCreateTag();
  const update = useUpdateTag();
  const remove = useDeleteTag();
  const [name, setName] = useState("");
  const [color, setColor] = useState<TagColor>("violet");

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ name, color }, { onSuccess: () => setName("") });
  }

  return (
    <div className="flex flex-col gap-8">
      {canSettings && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-[13px] font-medium">Who can tag</h2>
            <p className="mt-1 text-[12px] text-muted">
              Let people pick a tag when they post, such as a bug report or a suggestion. Require
              one when every suggestion needs a category.
            </p>
          </div>
          <Checkbox
            checked={settings?.customerTags ?? false}
            disabled={save.isPending}
            onChange={(checked) =>
              save.mutate(
                checked
                  ? { customerTags: true }
                  : { customerTags: false, customerTagsRequired: false },
              )
            }
          >
            Let people choose a tag on a new suggestion
          </Checkbox>
          <Checkbox
            checked={settings?.customerTagsRequired ?? false}
            disabled={save.isPending || noTags}
            onChange={(checked) =>
              save.mutate(
                checked
                  ? { customerTags: true, customerTagsRequired: true }
                  : { customerTagsRequired: false },
              )
            }
          >
            Require a tag before a suggestion can be posted
          </Checkbox>
          {noTags && (
            <p className="text-[12px] text-faint">Add a tag before you can require one.</p>
          )}
          <ErrorText error={save.error} />
        </section>
      )}
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Tags</h2>
          <p className="mt-1 text-[12px] text-muted">
            Name a tag and pick a colour, then apply it to a suggestion so it is easier to spot.
          </p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            className="input"
            aria-label="New tag name"
            placeholder="Tag name"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <ColorSwatches value={color} onChange={setColor} />
          <div className="flex items-center gap-2">
            <button type="submit" className="btn-primary h-8 px-3" disabled={create.isPending}>
              <Plus width={12} height={12} />
              Add tag
            </button>
            <ErrorText error={create.error} />
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-2">
        {isLoading && <p className="text-[12px] text-muted">Loading tags…</p>}
        {!tags && <ErrorText error={tagsError} />}
        {noTags && <p className="text-[12px] text-faint">No tags yet.</p>}
        {tags?.map((tag) => (
          <TagRow
            key={tag.id}
            tag={tag}
            pending={update.isPending || remove.isPending}
            error={
              (update.variables?.id === tag.id ? update.error : null) ??
              (remove.variables === tag.id ? remove.error : null)
            }
            onRename={(next) => update.mutate({ id: tag.id, name: next })}
            onColor={(next) => update.mutate({ id: tag.id, color: next })}
            onBoards={(boardIds) => update.mutate({ id: tag.id, boardIds })}
            onDelete={() => {
              if (
                confirm(`Delete the “${tag.name}” tag? It will come off every suggestion and task.`)
              ) {
                remove.mutate(tag.id);
              }
            }}
          />
        ))}
      </section>
    </div>
  );
}

function ColorSwatches({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: TagColor) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {TAG_COLORS.map((item) => {
        const selected = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-label={item.id}
            aria-pressed={selected}
            onClick={() => onChange(item.id)}
            className="inline-flex size-7 items-center justify-center rounded-full transition-transform hover:scale-105"
            style={{
              background: item.hex,
              boxShadow: selected ? `0 0 0 2px var(--surface), 0 0 0 3.5px ${item.hex}` : undefined,
            }}
          >
            {selected && <Check width={12} height={12} className="text-white" />}
          </button>
        );
      })}
    </div>
  );
}

function TagRow({
  tag,
  pending,
  error,
  onRename,
  onColor,
  onBoards,
  onDelete,
}: {
  tag: { id: number; name: string; color: string; boardIds: number[] };
  pending: boolean;
  error: Error | null;
  onRename: (name: string) => void;
  onColor: (color: TagColor) => void;
  onBoards: (boardIds: number[]) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tag.name);
  const [open, setOpen] = useState<"colour" | "boards" | null>(null);
  const { data: boards = [] } = useBoards();
  const limited = tag.boardIds.length > 0;
  const done = useRef(false);

  function save() {
    if (done.current) return;
    done.current = true;
    const next = name.trim();
    setEditing(false);
    if (!next || next === tag.name) {
      setName(tag.name);
      return;
    }
    onRename(next);
  }

  return (
    <div className="card flex flex-col gap-3 px-3 py-3">
      <div className="flex items-center gap-2">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: tagColorHex(tag.color) }}
        />
        {editing ? (
          <input
            className="input h-8 flex-1"
            value={name}
            maxLength={24}
            autoFocus
            aria-label={`Rename ${tag.name}`}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") {
                done.current = true;
                setName(tag.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-[13px] font-medium"
            onClick={() => {
              done.current = false;
              setName(tag.name);
              setEditing(true);
            }}
          >
            {tag.name}
          </button>
        )}
        <button
          type="button"
          className="btn-quiet h-7 px-2.5"
          aria-expanded={open === "boards"}
          onClick={() => setOpen((value) => (value === "boards" ? null : "boards"))}
        >
          {limited
            ? `${tag.boardIds.length} ${tag.boardIds.length === 1 ? "board" : "boards"}`
            : "Every board"}
        </button>
        <button
          type="button"
          className="btn-quiet h-7 px-2.5"
          aria-expanded={open === "colour"}
          onClick={() => setOpen((value) => (value === "colour" ? null : "colour"))}
        >
          Colour
        </button>
        <button
          type="button"
          className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-rose-500"
          aria-label={`Delete ${tag.name}`}
          disabled={pending}
          onClick={onDelete}
        >
          <Trash width={13} height={13} />
        </button>
      </div>
      {open === "colour" && <ColorSwatches value={tag.color} onChange={onColor} />}
      {open === "boards" && (
        <div className="flex flex-col gap-2">
          <p className="text-[12px] text-muted">
            Choose the boards this tag can be used on. Suggestions that already have it keep it.
          </p>
          <Checkbox checked={!limited} disabled={pending || !limited} onChange={() => onBoards([])}>
            Every board
          </Checkbox>
          {boards.map((board) => (
            <Checkbox
              key={board.id}
              checked={tag.boardIds.includes(board.id)}
              disabled={pending}
              onChange={(on) =>
                onBoards(
                  on
                    ? [...tag.boardIds, board.id]
                    : tag.boardIds.filter((boardId) => boardId !== board.id),
                )
              }
            >
              {board.name}
            </Checkbox>
          ))}
        </div>
      )}
      {error && <ErrorText error={error} />}
    </div>
  );
}
