export const EXTRA_CONFIRMATIONS = [
  "delete_post",
  "delete_comment",
  "merge_posts",
  "suspend_user",
  "delete_user",
  "invite_staff",
  "edit_roles",
  "download_backup",
  "restore_backup",
  "maintenance",
] as const;

export type ExtraConfirmation = (typeof EXTRA_CONFIRMATIONS)[number];

export const EXTRA_CONFIRMATION_LABELS: Record<ExtraConfirmation, string> = {
  delete_post: "Deleting a post",
  delete_comment: "Deleting someone's comment",
  merge_posts: "Merging posts",
  suspend_user: "Suspending or restoring someone",
  delete_user: "Deleting a user",
  invite_staff: "Inviting staff by email",
  edit_roles: "Creating, editing or deleting a role",
  download_backup: "Downloading a backup",
  restore_backup: "Restoring a backup",
  maintenance: "Turning maintenance mode on or off",
};

export function readExtraConfirmations(value: unknown): ExtraConfirmation[] {
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return EXTRA_CONFIRMATIONS.filter((key) => list.includes(key));
}
