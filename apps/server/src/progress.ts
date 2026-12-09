import { ISSUE_TRACKER_LABELS } from "@usercue/shared";
import { db } from "./db";
import { fallbackTitle, type GithubLinkRow } from "./github";
import type { PreviewRow } from "./previews";
import type { IssueLinkRow } from "./trackers";

export type ProgressKind =
  | "created"
  | "status"
  | "shipped"
  | "linked"
  | "merged"
  | "released"
  | "completed"
  | "preview"
  | "invited"
  | "validation";

export interface ProgressItem {
  id: string;
  kind: ProgressKind;
  at: number;
  title: string;
  detail: string;
  url: string | null;
  staffOnly: boolean;
}

const CREATION_WINDOW = 60;

const findPost = db.query<{ created_at: number; author_name: string }>(
  "SELECT created_at, author_name FROM posts WHERE id = ?",
);
const listChanges = db.query<{
  id: number;
  status: string;
  actor_name: string;
  created_at: number;
  name: string | null;
  category: string | null;
  private: number;
}>(
  `SELECT s.id, s.status, s.actor_name, s.created_at, w.name, w.category,
     COALESCE(w.private, 0) AS private
   FROM status_changes s LEFT JOIN workflow_statuses w ON w.id = s.status
   WHERE s.post_id = ?
   ORDER BY s.created_at, s.id`,
);
const listInvites = db.query<{
  id: number;
  actor_name: string;
  recipients: number;
  created_at: number;
}>(
  "SELECT id, actor_name, recipients, created_at FROM post_test_invites WHERE post_id = ? ORDER BY created_at, id",
);
const tallyAnswers = db.query<{ answer: string; n: number; last_at: number }>(
  `SELECT answer, COUNT(*)::int AS n, MAX(updated_at) AS last_at
   FROM post_validations WHERE post_id = ? GROUP BY answer`,
);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function githubEvents(link: GithubLinkRow): ProgressItem[] {
  const name = link.title || fallbackTitle(link);
  const staffOnly = link.public !== 1;
  const items: ProgressItem[] = [
    {
      id: `github-${link.id}`,
      kind: "linked",
      at: Number(link.created_at),
      title:
        link.kind === "pull"
          ? "Pull request linked"
          : link.kind === "release"
            ? "Release linked"
            : "Issue linked",
      detail: name,
      url: link.url,
      staffOnly,
    },
  ];
  const changed = Number(link.state_changed_at ?? link.fetched_at ?? link.created_at);
  if (link.kind === "pull" && link.state === "merged") {
    items.push({
      id: `github-${link.id}-merged`,
      kind: "merged",
      at: changed,
      title: "Pull request merged",
      detail: name,
      url: link.url,
      staffOnly,
    });
  }
  if (link.kind === "release" && (link.state === "released" || link.state === "prerelease")) {
    items.push({
      id: `github-${link.id}-released`,
      kind: "released",
      at: changed,
      title: link.state === "prerelease" ? "Pre-release published" : "Release published",
      detail: name,
      url: link.url,
      staffOnly,
    });
  }
  return items;
}

export function issueEvents(link: IssueLinkRow): ProgressItem[] {
  const label = ISSUE_TRACKER_LABELS[link.provider];
  const name = link.title ? `${link.key} ${link.title}` : link.key;
  const staffOnly = link.public !== 1;
  const url = link.url || null;
  const items: ProgressItem[] = [
    {
      id: `issue-${link.id}`,
      kind: "linked",
      at: Number(link.created_at),
      title: `${label} issue linked`,
      detail: name,
      url,
      staffOnly,
    },
  ];
  if (link.state === "done") {
    items.push({
      id: `issue-${link.id}-done`,
      kind: "completed",
      at: Number(link.state_changed_at ?? link.fetched_at ?? link.created_at),
      title: `${label} issue done`,
      detail: name,
      url,
      staffOnly,
    });
  }
  return items;
}

export async function buildProgress(options: {
  postId: number;
  staff: boolean;
  triage: boolean;
  links: GithubLinkRow[];
  issues?: IssueLinkRow[];
  previews: PreviewRow[];
}): Promise<ProgressItem[] | null> {
  const post = await findPost.get(options.postId);
  if (!post) return null;
  const items: ProgressItem[] = [
    {
      id: "created",
      kind: "created",
      at: Number(post.created_at),
      title: "Suggested",
      detail: post.author_name ? `by ${post.author_name}` : "",
      url: null,
      staffOnly: false,
    },
  ];

  const changes = (await listChanges.all(options.postId)).filter(
    (change) => options.staff || change.private !== 1,
  );
  let shipped = false;
  changes.forEach((change, index) => {
    const at = Number(change.created_at);
    if (index === 0 && at - Number(post.created_at) <= CREATION_WINDOW) return;
    const name = change.name ?? change.status;
    const ships = change.category === "complete" && !shipped;
    if (ships) shipped = true;
    items.push({
      id: `status-${change.id}`,
      kind: ships ? "shipped" : "status",
      at,
      title: ships ? "Shipped" : `Moved to ${name}`,
      detail: ships ? `Marked as ${name}` : change.actor_name ? `by ${change.actor_name}` : "",
      url: null,
      staffOnly: false,
    });
  });

  for (const link of options.links) {
    if (!options.staff && link.public !== 1) continue;
    items.push(...githubEvents(link));
  }

  for (const link of options.issues ?? []) {
    if (!options.staff && link.public !== 1) continue;
    items.push(...issueEvents(link));
  }

  for (const preview of options.previews) {
    items.push({
      id: `preview-${preview.id}`,
      kind: "preview",
      at: Number(preview.created_at),
      title: "Preview added",
      detail: preview.label,
      url: preview.url,
      staffOnly: false,
    });
  }

  for (const invite of await listInvites.all(options.postId)) {
    items.push({
      id: `invite-${invite.id}`,
      kind: "invited",
      at: Number(invite.created_at),
      title: "Testers invited",
      detail: options.staff
        ? `${plural(invite.recipients, "person", "people")} notified${invite.actor_name ? ` by ${invite.actor_name}` : ""}`
        : "Followers and voters were asked to try it",
      url: null,
      staffOnly: false,
    });
  }

  if (options.triage) {
    const tally = await tallyAnswers.all(options.postId);
    const total = tally.reduce((sum, row) => sum + row.n, 0);
    if (total > 0) {
      const count = (answer: string) => tally.find((row) => row.answer === answer)?.n ?? 0;
      items.push({
        id: "validation",
        kind: "validation",
        at: Math.max(...tally.map((row) => Number(row.last_at))),
        title: `${plural(total, "answer", "answers")} to “Does this solve your problem?”`,
        detail: `${count("yes")} yes, ${count("partly")} partly, ${count("not_yet")} not yet`,
        url: null,
        staffOnly: true,
      });
    }
  }

  const order: Record<ProgressKind, number> = {
    created: 0,
    status: 1,
    linked: 2,
    merged: 3,
    released: 4,
    completed: 4,
    preview: 5,
    invited: 6,
    shipped: 7,
    validation: 8,
  };
  return items.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}
