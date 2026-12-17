export const PM_PROVIDERS = ["linear", "jira", "clickup", "trello"] as const;
export type PmProvider = (typeof PM_PROVIDERS)[number];

export const PM_PROVIDER_LABELS: Record<PmProvider, string> = {
  linear: "Linear",
  jira: "Jira",
  clickup: "ClickUp",
  trello: "Trello",
};

export function isPmProvider(value: unknown): value is PmProvider {
  return typeof value === "string" && (PM_PROVIDERS as readonly string[]).includes(value);
}

export const PM_CREATE_MODES = ["manual", "created", "status"] as const;
export type PmCreateMode = (typeof PM_CREATE_MODES)[number];

export const PM_CREATE_MODE_LABELS: Record<PmCreateMode, string> = {
  manual: "Only by hand, from a suggestion",
  created: "For every new suggestion",
  status: "When a suggestion moves to one of these statuses",
};

export interface PmConfig {
  teamId?: string;
  site?: string;
  email?: string;
  projectKey?: string;
  issueType?: string;
  listId?: string;
  apiKey?: string;
  boardId?: string;
}

export const PM_SECRET_LABELS: Record<PmProvider, string> = {
  linear: "API key",
  jira: "API token",
  clickup: "Personal API token",
  trello: "API token",
};
