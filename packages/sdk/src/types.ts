export type Permission =
  | "dashboard"
  | "manage_posts"
  | "change_post_status"
  | "delete_posts"
  | "manage_boards"
  | "manage_tasks"
  | "manage_settings"
  | "manage_branding"
  | "manage_users"
  | "manage_roles"
  | "manage_staff"
  | "manage_staff_page"
  | "view_development"
  | "view_previews"
  | "view_tasks"
  | "view_team_notes";

export type StatusCategory = "open" | "planned" | "in_progress" | "complete" | "closed";
export type PostSort = "top" | "new" | "discussed" | "trending" | "priority";
export type PostVisibility = "public" | "staff" | "roles";
export type BoardVisibility = "public" | "members" | "roles";
export type FieldKind = "short_text" | "long_text" | "number" | "select" | "checkbox" | "url";
export type FieldValue = string | number | boolean;
export type PriorityLevel = 1 | 2 | 3 | 4 | 5;
export type TaskStatus = "todo" | "in_progress" | "blocked" | "done" | "cancelled";
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type TaskHealth = "on_track" | "at_risk" | "delayed";
export type ReportReason = "spam" | "abuse" | "off_topic" | "inappropriate" | "other";
export type ReportAction = "dismiss" | "resolve" | "delete" | "suspend";
export type ChangelogPublicationStatus = "draft" | "scheduled" | "published";
export type ChangelogReaction = "up" | "party" | "heart" | "rocket";

export interface RoleRef {
  id: number;
  name: string;
  iconUrl: string | null;
}

export interface Person {
  id: number;
  name: string;
  avatarUrl: string | null;
}

export interface Me {
  id: number;
  email: string;
  name: string;
  avatarUrl: string | null;
  roleId: number | null;
  roleName: string | null;
  roleIcon: string | null;
  roles: RoleRef[];
  permissions: Permission[];
  staff: boolean;
  suspended: boolean;
  hasPassword: boolean;
  emailUpdates: boolean;
  emailDigest: boolean;
  twoFactor: boolean;
  twoFactorRequired: boolean;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface PostFieldValue {
  id: number;
  label: string;
  kind: FieldKind;
  value: FieldValue;
  staffOnly?: boolean;
  shownInPost?: boolean;
}

export interface Post {
  id: number;
  title: string;
  body: string;
  status: string;
  privateStatus: string | null;
  visibility: PostVisibility;
  visibleRoles: { id: number; name: string }[];
  boardVisibility: BoardVisibility;
  authorName: string;
  authorId: number | null;
  authorAvatar: string | null;
  authorRoles: RoleRef[];
  pinned: boolean;
  archived: boolean;
  voteCount: number;
  commentCount: number;
  createdAt: number;
  board: string;
  boardName: string;
  voted: boolean;
  tags: Tag[];
  fields: PostFieldValue[];
  assignee: Person | null;
}

export interface Comment {
  id: number;
  parentId: number | null;
  authorName: string;
  authorId: number | null;
  authorAvatar: string | null;
  authorRoles: RoleRef[];
  body: string;
  isTeam: boolean;
  createdAt: number;
}

export interface StatusChange {
  id: number;
  status: string;
  actorName: string;
  actorAvatar: string | null;
  createdAt: number;
}

export interface PostDetail extends Post {
  comments: Comment[];
  history: StatusChange[];
  shippedIn: { id: number; title: string; publishedAt: number } | null;
  /** A linked changelog update that is still a draft or scheduled. */
  plannedIn: { id: number; title: string; scheduledFor: number | null } | null;
}

export interface PostListParams {
  board?: string;
  status?: string;
  q?: string;
  tag?: number | number[];
  tagMode?: "any" | "all";
  assignee?: number | "none";
  author?: number | string;
  createdAfter?: string;
  createdBefore?: string;
  minVotes?: number;
  sort?: PostSort;
  archived?: "include" | "only";
  privateStatus?: string;
  visibility?: "public" | "private";
  limit?: number;
  offset?: number;
}

export interface CreatePostInput {
  board: string;
  title?: string;
  body?: string;
  fields?: Record<string, FieldValue | null>;
  tagIds?: number[];
  visibility?: PostVisibility;
  roleIds?: number[];
}

export interface UpdatePostInput {
  board?: string;
  status?: string;
  privateStatus?: string | null;
  title?: string;
  body?: string;
  assigneeId?: number | null;
  tagIds?: number[];
  impact?: PriorityLevel | null;
  effort?: PriorityLevel | null;
}

export interface PostAuthor {
  id: number | null;
  name: string;
}

export interface SimilarPost {
  id: number;
  title: string;
  status: string;
  voteCount: number;
  board: string;
}

export interface FollowState {
  following: boolean;
  signedIn: boolean;
}

export interface PostVisibilitySetting {
  visibility: PostVisibility;
  roles: { id: number; name: string }[];
}

export interface ProgressItem {
  id: string;
  kind:
    | "created"
    | "status"
    | "shipped"
    | "linked"
    | "merged"
    | "released"
    | "preview"
    | "invited"
    | "validation";
  at: number;
  title: string;
  detail: string;
  url: string | null;
  staffOnly: boolean;
}

export interface Board {
  id: number;
  slug: string;
  name: string;
  icon: string;
  guidelines: string;
  visibility: BoardVisibility;
  roleIds: number[];
}

export interface BoardField {
  id: number;
  kind: FieldKind;
  label: string;
  help: string;
  required: boolean;
  staffOnly: boolean;
  options: string[];
}

export interface BoardForm {
  boardId: number;
  board: string;
  boardName: string;
  template: string;
  form: boolean;
  titlePattern: string;
  requirements: { titleMin: number; titleMax: number; bodyMin: number; bodyMax: number };
  fields: BoardField[];
}

export interface WorkflowStatus {
  id: string;
  name: string;
  icon: string;
  color: string;
  category: StatusCategory;
  private: boolean;
  roadmap: boolean;
  description: string;
}

export interface WorkflowStatusInput {
  name: string;
  icon: string;
  color: string;
  private?: boolean;
  roadmap?: boolean;
  description?: string;
}

export interface RoadmapPage {
  title: string;
  intro: string;
  custom: boolean;
}

export interface ChangelogEntry {
  id: number;
  title: string;
  body: string;
  markdown: string;
  authorName: string;
  authorAvatar: string | null;
  authorRoles: RoleRef[];
  commentCount: number;
  reactions: {
    id: ChangelogReaction;
    count: number;
    mine: boolean;
    people: { name: string; avatarUrl: string | null }[];
  }[];
  contributors: Person[];
  linkedPosts: { id: number; title: string }[];
  linkedPost: { id: number; title: string } | null;
  imageUrl: string | null;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  publicationStatus: ChangelogPublicationStatus;
}

export interface Changelog {
  enabled: boolean;
  commentsEnabled: boolean;
  reactionsEnabled: boolean;
  rssUrl: string | null;
  entries: ChangelogEntry[];
}

export interface Task {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  health: TaskHealth | null;
  blockedReason: string;
  openBlockers: number;
  dueDate: string | null;
  overdue: boolean;
  members: Person[];
  parentId: number | null;
  parentTitle: string | null;
  subtasks: { total: number; done: number };
  manager: Person | null;
  creatorName: string;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export interface TaskListParams {
  person?: "me" | "none" | number;
  status?: TaskStatus | "open";
  priority?: TaskPriority;
  q?: string;
  title?: string;
  subtasks?: boolean;
  limit?: number;
  offset?: number;
}

export interface TaskCounts {
  total: number;
  open: number;
  overdue: number;
  blocked: number;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  managerId?: number | null;
  parentId?: number | null;
  memberIds?: number[];
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  managerId?: number | null;
  parentId?: number | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string;
  health?: TaskHealth | "";
  blockedReason?: string;
}

export interface ReportTarget {
  postId: number;
  commentId?: number | null;
}

export interface CreateReportInput extends ReportTarget {
  reason: ReportReason;
  details?: string;
}

export interface ResolveReportInput extends ReportTarget {
  action: ReportAction;
}

export interface ReportGroup {
  postId: number;
  commentId: number | null;
  kind: "post" | "comment";
  title: string;
  excerpt: string;
  authorName: string;
  authorId: number | null;
  authorSuspended: boolean;
  count: number;
  lastAt: number;
  reasons: { reason: ReportReason; count: number }[];
  entries: {
    id: number;
    reason: ReportReason;
    details: string;
    reporterName: string;
    createdAt: number;
  }[];
}

export type WebhookEvent =
  | "post.created"
  | "post.status_changed"
  | "post.merged"
  | "comment.created"
  | "changelog.published"
  | "ping";

export interface WebhookDelivery<Data = Record<string, unknown>> {
  id: string;
  event: WebhookEvent;
  createdAt: string;
  data: Data;
}

export interface Ok {
  ok: true;
}
