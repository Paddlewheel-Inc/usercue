export const WEBHOOK_EVENT_IDS = [
  "post.created",
  "post.updated",
  "post.status_changed",
  "post.merged",
  "comment.created",
  "comment.updated",
  "changelog.published",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENT_IDS)[number];

export const WEBHOOK_EVENT_LABELS: Record<WebhookEvent, string> = {
  "post.created": "New post",
  "post.updated": "Post edited",
  "post.status_changed": "Status changed",
  "post.merged": "Posts merged",
  "comment.created": "New comment",
  "comment.updated": "Comment edited",
  "changelog.published": "Changelog entry published",
};

export const WEBHOOK_LIMITS = { name: 60, url: 2000, perWorkspace: 20 } as const;
