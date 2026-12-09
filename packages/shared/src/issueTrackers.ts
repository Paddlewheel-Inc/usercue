export const ISSUE_TRACKERS = ["linear", "jira"] as const;
export type IssueTracker = (typeof ISSUE_TRACKERS)[number];

export const ISSUE_TRACKER_LABELS: Record<IssueTracker, string> = {
  linear: "Linear",
  jira: "Jira",
};

export function isIssueTracker(value: unknown): value is IssueTracker {
  return typeof value === "string" && (ISSUE_TRACKERS as readonly string[]).includes(value);
}

export const ISSUE_STATES = ["backlog", "todo", "in_progress", "done", "canceled"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];

export const ISSUE_STATE_LABELS: Record<IssueState, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  canceled: "Cancelled",
};

const ISSUE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,49}-[1-9][0-9]{0,8}$/;

export function looksLikeIssueKey(value: string): boolean {
  return ISSUE_KEY.test(value.trim());
}
