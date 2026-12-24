export const AUTOMOD_TARGETS = ["all", "posts", "comments"] as const;
export type AutomodTarget = (typeof AUTOMOD_TARGETS)[number];

export const AUTOMOD_ACTIONS = ["block", "report"] as const;
export type AutomodAction = (typeof AUTOMOD_ACTIONS)[number];

export const AUTOMOD_TARGET_LABELS: Record<AutomodTarget, string> = {
  all: "Suggestions and comments",
  posts: "Suggestions",
  comments: "Comments",
};

export const AUTOMOD_ACTION_LABELS: Record<AutomodAction, string> = {
  block: "Block it",
  report: "Post it and report it",
};

export const AUTOMOD_LIMITS = { pattern: 200, count: 50 } as const;
