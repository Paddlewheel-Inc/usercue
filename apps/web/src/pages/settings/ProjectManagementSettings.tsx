import {
  PM_CREATE_MODE_LABELS,
  PM_CREATE_MODES,
  PM_PROVIDER_LABELS,
  PM_PROVIDERS,
  PM_SECRET_LABELS,
  type PmConfig,
  type PmCreateMode,
  type PmProvider,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { timeAgo } from "../../lib/format";
import {
  useDisconnectProjectManagement,
  useProjectManagement,
  useProjectOptions,
  useSaveProjectManagement,
} from "../../lib/projectManagement";
import { can, useMe } from "../../lib/queries";
import { useWorkflow } from "../../lib/workflow";

const PROVIDER_OPTIONS = PM_PROVIDERS.map((value) => ({ value, label: PM_PROVIDER_LABELS[value] }));
const MODE_OPTIONS = PM_CREATE_MODES.map((value) => ({
  value,
  label: PM_CREATE_MODE_LABELS[value],
}));

const SECRET_HELP: Record<PmProvider, string> = {
  linear: "Create a personal API key in Linear under Settings, Account, Security & access.",
  jira: "Create an API token without scopes at id.atlassian.com, then add the email address of the account it belongs to.",
  clickup: "Copy your personal token from ClickUp under Settings, Apps. It starts with pk_.",
  trello:
    "Use a Trello Power-Up API key and a personal token made for that key. The token is stored encrypted; the key is saved with this connection so boards and lists can be loaded.",
};

const SECRET_PLACEHOLDERS: Record<PmProvider, string> = {
  linear: "Paste the API key",
  jira: "Paste the API token",
  clickup: "Paste the personal API token",
  trello: "Paste the API token",
};

const TARGET_FIELDS: Record<PmProvider, (keyof PmConfig)[]> = {
  linear: ["teamId"],
  jira: ["site", "projectKey", "issueType"],
  clickup: ["listId"],
  trello: ["apiKey", "boardId", "listId"],
};

const TARGET_NAMES: Record<PmProvider, string> = {
  linear: "team",
  jira: "project",
  clickup: "list",
  trello: "board",
};

function siteOrigin(value: string | undefined) {
  if (!value) return "";
  try {
    return new URL(value.trim()).origin;
  } catch {
    return value.trim();
  }
}

export function ProjectManagementSettings() {
  const { data: me } = useMe();
  const allowed = can(me, "manage_settings");
  const { data } = useProjectManagement(allowed);
  const save = useSaveProjectManagement();
  const disconnect = useDisconnectProjectManagement();
  const options = useProjectOptions();
  const { all: statuses } = useWorkflow();
  const toast = useToast();

  const [provider, setProvider] = useState<PmProvider>("linear");
  const [secret, setSecret] = useState("");
  const [config, setConfig] = useState<PmConfig>({});
  const [createMode, setCreateMode] = useState<PmCreateMode>("manual");
  const [createStatuses, setCreateStatuses] = useState<string[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [enabled, setEnabled] = useState(false);

  const saved = data?.connected ? data : null;
  const loadOptions = options.mutate;

  useEffect(() => {
    if (!saved) return;
    setProvider(saved.provider);
    setConfig(saved.config);
    setCreateMode(saved.createMode);
    setCreateStatuses(saved.createStatuses);
    setStatusMap(saved.statusMap);
    setEnabled(saved.enabled);
  }, [saved]);

  const ready = Boolean(saved?.secretSet);
  useEffect(() => {
    if (ready) loadOptions();
  }, [ready, loadOptions]);

  if (!allowed || !data) return null;

  const sameProvider = saved?.provider === provider;
  const choices = sameProvider ? options.data : undefined;
  const targetChanged =
    sameProvider &&
    TARGET_FIELDS[provider].some((key) => (config[key] ?? "") !== (saved?.config[key] ?? ""));
  const states = targetChanged ? undefined : choices?.states;
  const issueTypes =
    sameProvider && (config.projectKey ?? "") === (saved?.config.projectKey ?? "")
      ? (choices?.issueTypes ?? [])
      : [];
  const issueType =
    config.issueType || (issueTypes.includes("Task") ? "Task" : (issueTypes[0] ?? ""));
  const field = (key: keyof PmConfig) => (value: string) =>
    setConfig((current) => ({ ...current, [key]: value }));

  function changeProvider(next: PmProvider) {
    setProvider(next);
    setSecret("");
    if (next === saved?.provider) {
      setConfig(saved.config);
      setStatusMap(saved.statusMap);
    } else {
      setConfig({});
      setStatusMap({});
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      {
        provider,
        secret: secret.trim() || undefined,
        config:
          provider === "jira" ? { ...config, issueType, site: siteOrigin(config.site) } : config,
        createMode,
        createStatuses: createMode === "status" ? createStatuses : [],
        statusMap: targetChanged
          ? {}
          : Object.fromEntries(
              Object.entries(statusMap).filter(
                ([, state]) => state && (!states || states.some((item) => item.id === state)),
              ),
            ),
        enabled,
      },
      {
        onSuccess: (result) => {
          setSecret("");
          toast({ message: `${PM_PROVIDER_LABELS[provider]} settings saved.` });
          if (result.connected && result.secretSet) loadOptions();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <SectionHead title="Project management">
        Turn suggestions into cards in Linear, Jira, ClickUp, or Trello. When a suggestion changes
        status, its card can move to a matching column. Credentials are stored encrypted.
      </SectionHead>

      <div className="flex flex-wrap gap-2">
        <div className="flex w-40 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Tool</span>
          <Select
            label="Tool"
            value={provider}
            options={PROVIDER_OPTIONS}
            onChange={changeProvider}
          />
        </div>
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">{PM_SECRET_LABELS[provider]}</span>
          <input
            className="input"
            type="password"
            value={secret}
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            placeholder={
              sameProvider && saved?.secretSet
                ? `Leave blank to keep the current ${provider === "linear" ? "key" : "token"}`
                : SECRET_PLACEHOLDERS[provider]
            }
            onChange={(e) => setSecret(e.target.value)}
          />
        </label>
      </div>
      <p className="-mt-2 px-1 text-[11px] text-faint">{SECRET_HELP[provider]}</p>
      {saved?.secretSet && !sameProvider && (
        <p className="-mt-2 px-1 text-[11px] text-muted">
          Switching to {PM_PROVIDER_LABELS[provider]} removes the saved{" "}
          {PM_PROVIDER_LABELS[saved.provider]} {PM_SECRET_LABELS[saved.provider].toLowerCase()}.
        </p>
      )}

      {provider === "linear" &&
        (choices?.targets.length ? (
          <Select
            label="Team"
            value={config.teamId ?? ""}
            options={[
              { value: "", label: "Choose a team" },
              ...choices.targets.map((team) => ({ value: team.id, label: team.name })),
            ]}
            onChange={field("teamId")}
          />
        ) : (
          <p className="px-1 text-[12px] text-muted">
            {ready && sameProvider
              ? options.isPending
                ? "Loading teams from Linear…"
                : "Linear didn't return any teams for this key."
              : "Save the API key to choose the team cards go to."}
          </p>
        ))}

      {provider === "jira" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField
            label="Site address"
            maxLength={200}
            value={config.site ?? ""}
            placeholder="https://your-team.atlassian.net"
            onChange={field("site")}
          />
          <TextField
            label="Account email"
            maxLength={200}
            value={config.email ?? ""}
            placeholder="you@example.com"
            onChange={field("email")}
          />
          {choices?.targets.length ? (
            <Select
              label="Project"
              value={config.projectKey ?? ""}
              options={[
                { value: "", label: "Choose a project" },
                ...choices.targets.map((project) => ({
                  value: project.id,
                  label: `${project.name} (${project.id})`,
                })),
              ]}
              onChange={field("projectKey")}
            />
          ) : (
            <TextField
              label="Project key"
              value={config.projectKey ?? ""}
              placeholder="FB"
              onChange={(value) => field("projectKey")(value.toUpperCase())}
            />
          )}
          {issueTypes.length ? (
            <Select
              label="Issue type"
              value={issueType}
              options={issueTypes.map((type) => ({ value: type, label: type }))}
              onChange={field("issueType")}
            />
          ) : (
            <TextField
              label="Issue type"
              value={config.issueType ?? ""}
              placeholder="Task"
              onChange={field("issueType")}
            />
          )}
        </div>
      )}

      {provider === "clickup" && (
        <TextField
          label="List ID"
          value={config.listId ?? ""}
          placeholder="901234567"
          hint="Open the list in ClickUp and copy the number at the end of its address."
          onChange={(value) => field("listId")(value.match(/(\d+)\D*$/)?.[1] ?? "")}
        />
      )}

      {provider === "trello" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField
            label="API key"
            maxLength={200}
            value={config.apiKey ?? ""}
            placeholder="Paste the Trello API key"
            onChange={field("apiKey")}
          />
          {choices?.targets.length ? (
            <Select
              label="Board"
              value={config.boardId ?? ""}
              options={[
                { value: "", label: "Choose a board" },
                ...choices.targets.map((board) => ({ value: board.id, label: board.name })),
              ]}
              onChange={(value) => {
                field("boardId")(value);
                setConfig((current) => ({ ...current, boardId: value, listId: "" }));
                setStatusMap({});
              }}
            />
          ) : (
            <p className="px-1 text-[12px] text-muted sm:col-span-2">
              {ready && sameProvider
                ? options.isPending
                  ? "Loading boards from Trello…"
                  : "Trello didn't return any boards for this key and token."
                : "Save the API key and token to choose a board."}
            </p>
          )}
          {choices?.targets.length ? (
            choices.states.length ? (
              <Select
                label="List for new cards"
                value={config.listId ?? ""}
                options={[
                  { value: "", label: "Choose a list" },
                  ...choices.states.map((list) => ({ value: list.id, label: list.name })),
                ]}
                onChange={field("listId")}
              />
            ) : (
              <p className="px-1 text-[12px] text-muted sm:col-span-2">
                {config.boardId
                  ? targetChanged
                    ? "Save to load the lists for this board."
                    : "Trello didn't return any open lists for this board."
                  : "Choose a board to load its lists."}
              </p>
            )
          ) : null}
        </div>
      )}

      <Select
        label="Create cards"
        value={createMode}
        options={MODE_OPTIONS}
        onChange={setCreateMode}
      />
      {createMode === "status" && (
        <div className="flex flex-wrap gap-x-4 gap-y-2 px-1">
          {statuses.map((status) => (
            <Checkbox
              key={status.id}
              checked={createStatuses.includes(status.id)}
              onChange={(on) =>
                setCreateStatuses((current) =>
                  on ? [...current, status.id] : current.filter((id) => id !== status.id),
                )
              }
            >
              {status.name}
            </Checkbox>
          ))}
        </div>
      )}

      {states?.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-[12px] font-medium">Status mapping</h3>
          <p className="text-[12px] text-muted">
            Pick where a card goes when its suggestion changes status.
          </p>
          <ul className="mt-1 flex flex-col gap-1.5">
            {statuses.map((status) => (
              <li key={status.id} className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: status.color }}
                  />
                  <span className="truncate">{status.name}</span>
                </span>
                <div className="w-48 shrink-0">
                  <Select
                    label={`${PM_PROVIDER_LABELS[provider]} column for ${status.name}`}
                    value={statusMap[status.id] ?? ""}
                    options={[
                      { value: "", label: "Don't move" },
                      ...states.map((state) => ({ value: state.id, label: state.name })),
                    ]}
                    onChange={(state) =>
                      setStatusMap((current) => ({ ...current, [status.id]: state }))
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        ready &&
        sameProvider && (
          <p className="px-1 text-[12px] text-muted">
            {options.isPending
              ? `Loading columns from ${PM_PROVIDER_LABELS[provider]}…`
              : targetChanged
                ? `Save to load the columns for this ${TARGET_NAMES[provider]}.`
                : `Choose where cards go and save to map statuses to ${PM_PROVIDER_LABELS[provider]} columns.`}
          </p>
        )
      )}
      <ErrorText error={options.error} />

      <Checkbox checked={enabled} onChange={setEnabled}>
        Create and move cards in {PM_PROVIDER_LABELS[provider]}
      </Checkbox>

      {saved?.lastError && (
        <p className="rounded-2xl bg-rose-500/10 px-3.5 py-3 text-[12px] text-rose-500">
          The last card update failed
          {saved.lastErrorAt ? ` ${timeAgo(saved.lastErrorAt)}` : ""}: {saved.lastError}
        </p>
      )}

      <div className="flex items-center gap-2">
        <ErrorText error={save.error ?? disconnect.error} />
        <div className="flex-1" />
        {saved && (
          <button
            type="button"
            className="btn-quiet h-9 bg-rose-500/10 px-3 text-rose-500 hover:bg-rose-500/15"
            disabled={disconnect.isPending}
            onClick={() =>
              confirm(
                `Disconnect ${PM_PROVIDER_LABELS[saved.provider]}? Cards keep their links, but you'll need to set the connection up again.`,
              ) &&
              disconnect.mutate(undefined, {
                onSuccess: () => {
                  setSecret("");
                  setEnabled(false);
                  options.reset();
                  toast({ message: "Disconnected. Existing cards keep their links." });
                },
              })
            }
          >
            Disconnect
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}

function TextField({
  label,
  value,
  placeholder,
  hint,
  maxLength = 100,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  hint?: string;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-[11px] text-muted">{label}</span>
      <input
        className="input"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <span className="px-1 text-[11px] text-faint">{hint}</span>}
    </label>
  );
}
