import { db, initDb } from "./db";
import { env } from "./env";
import { initRoles, memberRoleId, ownerRoleId, staffRoleId } from "./roles";

if (env.production) throw new Error("Refusing to seed a production database.");

const reset = process.argv.includes("--reset");
const PASSWORD = "password123";

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const ago = (days: number, hours = 0) => now - Math.round(days * DAY) - hours * 3600;

await initDb();
await initRoles();

const existing = await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM posts").get();
if (existing?.n && !reset) {
  console.error(`The database already has ${existing.n} posts. Run with --reset to replace them.`);
  process.exit(1);
}

if (reset) {
  await db.exec(`
    TRUNCATE posts, boards, tags, tasks, changelog_entries, notifications, audit_log,
      saved_views, sessions, identities, oauth_accounts, staff_page_entries, staff_page_groups
      RESTART IDENTITY CASCADE;
    DELETE FROM users WHERE email LIKE '%@demo.usercue.test';
  `);
}

const owner = await ownerRoleId();
const staff = await staffRoleId();
const member = await memberRoleId();
const hash = await Bun.password.hash(PASSWORD);

const PEOPLE = [
  { email: "ava@demo.usercue.test", name: "Ava Chen", role: owner },
  { email: "marcus@demo.usercue.test", name: "Marcus Reid", role: staff },
  { email: "priya@demo.usercue.test", name: "Priya Nair", role: staff },
  { email: "jonas@demo.usercue.test", name: "Jonas Weber", role: member },
  { email: "sofia@demo.usercue.test", name: "Sofia Alvarez", role: member },
  { email: "tom@demo.usercue.test", name: "Tom Okafor", role: member },
];
const uid: Record<string, number> = {};
for (const p of PEOPLE) {
  const row = await db
    .query<{ id: number }>(
      `INSERT INTO users (email, name, password_hash, role_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
    .get(p.email, p.name, hash, p.role);
  uid[p.name] = row!.id;
  await db.exec(
    `INSERT INTO user_roles (user_id, role_id) VALUES (${row!.id}, ${p.role}) ON CONFLICT DO NOTHING`,
  );
}
const ava = "Ava Chen";
const marcus = "Marcus Reid";
const priya = "Priya Nair";

await db.exec(`
  UPDATE workspace SET
    site_name = 'Acme Feedback',
    site_description = 'Tell us what to build next.',
    changelog_enabled = 1,
    changelog_comments = 1,
    changelog_reactions = 1,
    assignment_mode = 'off'
  WHERE id = 1
`);

const boardRows = [
  { slug: "feature-requests", name: "Feature requests" },
  { slug: "bugs", name: "Bugs" },
  { slug: "integrations", name: "Integrations" },
];
const board: Record<string, number> = {};
for (const b of boardRows) {
  const row = await db
    .query<{ id: number }>(
      `INSERT INTO boards (slug, name) VALUES (?, ?)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
    .get(b.slug, b.name);
  board[b.slug] = row!.id;
}

const TAGS = [
  { name: "Enterprise", color: "#8b5cf6" },
  { name: "Mobile", color: "#0ea5e9" },
  { name: "Quick win", color: "#10b981" },
  { name: "Needs design", color: "#f59e0b" },
  { name: "Performance", color: "#ef4444" },
  { name: "API", color: "#64748b" },
];
const tag: Record<string, number> = {};
for (const t of TAGS) {
  const row = await db
    .query<{ id: number }>(
      `INSERT INTO tags (name, color) VALUES (?, ?)
       ON CONFLICT (lower(name)) DO UPDATE SET color = EXCLUDED.color RETURNING id`,
    )
    .get(t.name, t.color);
  tag[t.name] = row!.id;
}

interface SeedComment {
  by: string;
  body: string;
  team?: boolean;
  daysAgo: number;
  replies?: Omit<SeedComment, "replies">[];
}
interface SeedPost {
  board: string;
  title: string;
  body: string;
  status: string;
  author: string;
  votes: number;
  daysAgo: number;
  tags?: string[];
  assignee?: string;
  impact?: number;
  effort?: number;
  comments?: SeedComment[];
  history?: { status: string; by: string; daysAgo: number }[];
}

const POSTS: SeedPost[] = [
  {
    board: "feature-requests",
    title: "Dark mode for the whole app",
    body: "Working late and the white background is brutal. A dark theme that follows the system setting would be great.",
    status: "in_progress",
    author: "Jonas Weber",
    votes: 142,
    daysAgo: 48,
    tags: ["Quick win"],
    assignee: marcus,
    impact: 4,
    effort: 2,
    comments: [
      {
        by: "Sofia Alvarez",
        body: "+1, please also respect `prefers-color-scheme` so it switches automatically.",
        daysAgo: 45,
      },
      {
        by: marcus,
        body: "We started on this last week. Colour tokens are done, now working through the long tail of screens.",
        team: true,
        daysAgo: 6,
        replies: [
          { by: "Jonas Weber", body: "Amazing, thank you!", daysAgo: 6 },
          {
            by: marcus,
            body: "Beta should land in the next release.",
            team: true,
            daysAgo: 5,
          },
        ],
      },
    ],
    history: [
      { status: "planned", by: ava, daysAgo: 30 },
      { status: "in_progress", by: marcus, daysAgo: 8 },
    ],
  },
  {
    board: "feature-requests",
    title: "Slack notifications when a post changes status",
    body: "Our team lives in Slack. Posting a message in a channel when something moves to Planned or Complete would save us checking the board.",
    status: "planned",
    author: "Tom Okafor",
    votes: 97,
    daysAgo: 36,
    tags: ["Enterprise", "API"],
    assignee: priya,
    impact: 4,
    effort: 3,
    comments: [
      {
        by: priya,
        body: "Scoping this now. Would a per-board channel mapping work for you?",
        team: true,
        daysAgo: 12,
        replies: [
          {
            by: "Tom Okafor",
            body: "Per-board would be perfect, we split by product area.",
            daysAgo: 11,
          },
        ],
      },
    ],
    history: [{ status: "planned", by: priya, daysAgo: 12 }],
  },
  {
    board: "feature-requests",
    title: "Export feedback to CSV",
    body: "I need to share a list of top requests with leadership. A CSV export with title, votes, status and tags would cover it.",
    status: "open",
    author: "Sofia Alvarez",
    votes: 64,
    daysAgo: 20,
    tags: ["Quick win"],
    impact: 3,
    effort: 1,
    comments: [
      { by: "Jonas Weber", body: "Yes, also a filter before export please.", daysAgo: 18 },
    ],
  },
  {
    board: "feature-requests",
    title: "Roadmap view for customers",
    body: "A public roadmap grouped by Planned / In Progress / Complete so customers can see where things stand without asking support.",
    status: "planned",
    author: "Marcus Reid",
    votes: 211,
    daysAgo: 70,
    tags: ["Needs design"],
    assignee: ava,
    impact: 5,
    effort: 4,
    comments: [
      {
        by: ava,
        body: "This is our biggest ask. Design is underway, we will share mockups here.",
        team: true,
        daysAgo: 25,
      },
      { by: "Tom Okafor", body: "Looking forward to this one.", daysAgo: 24 },
      { by: "Sofia Alvarez", body: "Will it support filtering by board?", daysAgo: 22 },
    ],
    history: [{ status: "planned", by: ava, daysAgo: 25 }],
  },
  {
    board: "feature-requests",
    title: "Single sign-on with Okta",
    body: "Our security team requires SSO for any tool with customer data. SAML or OIDC through Okta would unblock us.",
    status: "open",
    author: "Tom Okafor",
    votes: 58,
    daysAgo: 15,
    tags: ["Enterprise"],
    impact: 5,
    effort: 5,
  },
  {
    board: "feature-requests",
    title: "Keyboard shortcuts for triage",
    body: "J/K to move between posts, 1-5 to set status. Triaging fifty posts with the mouse is slow.",
    status: "complete",
    author: "Priya Nair",
    votes: 39,
    daysAgo: 90,
    tags: ["Quick win"],
    assignee: marcus,
    impact: 3,
    effort: 2,
    comments: [
      {
        by: marcus,
        body: "Shipped! Press `?` anywhere in the dashboard to see all shortcuts.",
        team: true,
        daysAgo: 52,
      },
    ],
    history: [
      { status: "planned", by: ava, daysAgo: 80 },
      { status: "in_progress", by: marcus, daysAgo: 62 },
      { status: "complete", by: marcus, daysAgo: 52 },
    ],
  },
  {
    board: "feature-requests",
    title: "Allow attaching screenshots to posts",
    body: "Pasting an image into the post body would make it far easier to explain UI suggestions.",
    status: "complete",
    author: "Jonas Weber",
    votes: 73,
    daysAgo: 110,
    impact: 4,
    effort: 2,
    history: [
      { status: "in_progress", by: priya, daysAgo: 85 },
      { status: "complete", by: priya, daysAgo: 70 },
    ],
  },
  {
    board: "feature-requests",
    title: "Gamified leaderboard of top contributors",
    body: "Show who posts and votes the most. Could encourage more participation.",
    status: "closed",
    author: "Tom Okafor",
    votes: 4,
    daysAgo: 60,
    comments: [
      {
        by: ava,
        body: "Thanks for the idea. We would rather not rank customers publicly, so we are closing this one.",
        team: true,
        daysAgo: 55,
      },
    ],
    history: [{ status: "closed", by: ava, daysAgo: 55 }],
  },
  {
    board: "bugs",
    title: "Vote count does not update until refresh",
    body: "I click the vote arrow, the arrow highlights, but the number stays the same until I reload the page. Chrome on macOS.",
    status: "in_progress",
    author: "Sofia Alvarez",
    votes: 31,
    daysAgo: 9,
    tags: ["Performance"],
    assignee: marcus,
    impact: 3,
    effort: 1,
    comments: [
      {
        by: marcus,
        body: "Reproduced. The optimistic update is being overwritten by a stale response. Fix incoming.",
        team: true,
        daysAgo: 3,
      },
    ],
    history: [{ status: "in_progress", by: marcus, daysAgo: 3 }],
  },
  {
    board: "bugs",
    title: "Mobile layout cuts off the status badge",
    body: "On my iPhone the status pill on the post list is clipped when the title is long.",
    status: "open",
    author: "Jonas Weber",
    votes: 18,
    daysAgo: 4,
    tags: ["Mobile", "Quick win"],
    impact: 2,
    effort: 1,
  },
  {
    board: "bugs",
    title: "Search returns no results for hyphenated words",
    body: "Searching for `sign-on` finds nothing but `sign on` works. Expected both.",
    status: "planned",
    author: "Priya Nair",
    votes: 12,
    daysAgo: 14,
    assignee: priya,
    impact: 2,
    effort: 2,
    history: [{ status: "planned", by: priya, daysAgo: 10 }],
  },
  {
    board: "bugs",
    title: "Notification emails link to localhost",
    body: "The links in the update emails point at localhost instead of our domain.",
    status: "complete",
    author: "Tom Okafor",
    votes: 22,
    daysAgo: 40,
    tags: ["API"],
    assignee: priya,
    comments: [
      {
        by: priya,
        body: "Fixed. Set `PUBLIC_URL` and links will use it.",
        team: true,
        daysAgo: 33,
      },
    ],
    history: [{ status: "complete", by: priya, daysAgo: 33 }],
  },
  {
    board: "bugs",
    title: "Duplicate posts after a slow submit",
    body: "If the network is slow and I click Submit twice, two identical posts get created.",
    status: "open",
    author: "Sofia Alvarez",
    votes: 9,
    daysAgo: 2,
    impact: 2,
    effort: 2,
  },
  {
    board: "integrations",
    title: "GitHub issue sync",
    body: "Link a post to a GitHub issue and mirror the status. When the issue closes, the post should move to Complete.",
    status: "open",
    author: "Marcus Reid",
    votes: 86,
    daysAgo: 28,
    tags: ["API", "Enterprise"],
    impact: 4,
    effort: 4,
    comments: [
      {
        by: "Tom Okafor",
        body: "Linear would be even better for us, but GitHub is a great start.",
        daysAgo: 26,
      },
    ],
  },
  {
    board: "integrations",
    title: "Zapier integration",
    body: "A Zapier trigger for new posts and a status-change trigger would let us automate a lot.",
    status: "planned",
    author: "Jonas Weber",
    votes: 47,
    daysAgo: 33,
    tags: ["API"],
    assignee: priya,
    impact: 3,
    effort: 3,
    history: [{ status: "planned", by: priya, daysAgo: 20 }],
  },
  {
    board: "integrations",
    title: "Intercom widget embed",
    body: "Surface the feedback board inside our Intercom messenger so users can submit without leaving the app.",
    status: "open",
    author: "Sofia Alvarez",
    votes: 15,
    daysAgo: 6,
    impact: 3,
    effort: 3,
  },
];

const insertPost = db.query<{ id: number }>(
  `INSERT INTO posts (board_id, title, body, status, author_name, author_id, assignee_id,
                      vote_count, comment_count, impact, effort, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?) RETURNING id`,
);
const insertVote = db.query(
  "INSERT INTO votes (post_id, voter_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
);
const insertComment = db.query<{ id: number }>(
  `INSERT INTO comments (post_id, parent_id, author_name, author_id, body, is_team, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const insertPostTag = db.query(
  "INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const insertChange = db.query(
  "INSERT INTO status_changes (post_id, status, actor_id, actor_name, created_at) VALUES (?, ?, ?, ?, ?)",
);

const postIds: number[] = [];
let commentsTotal = 0;
let votesTotal = 0;

for (const p of POSTS) {
  const created = ago(p.daysAgo);
  const row = await insertPost.get(
    board[p.board],
    p.title,
    p.body,
    p.status,
    p.author,
    uid[p.author] ?? null,
    p.assignee ? uid[p.assignee] : null,
    p.impact ?? null,
    p.effort ?? null,
    created,
  );
  const id = row!.id;
  postIds.push(id);

  await insertChange.run(id, "open", uid[p.author] ?? null, p.author, created);
  for (const h of p.history ?? []) {
    await insertChange.run(id, h.status, uid[h.by], h.by, ago(h.daysAgo));
  }

  for (const t of p.tags ?? []) await insertPostTag.run(id, tag[t]);

  for (let i = 0; i < p.votes; i++) {
    const at = created + Math.floor(Math.random() * Math.max(1, now - created));
    await insertVote.run(id, `demo-${id}-${i}`, at);
  }
  votesTotal += p.votes;

  let count = 0;
  for (const c of p.comments ?? []) {
    const top = await insertComment.get(
      id,
      null,
      c.by,
      uid[c.by] ?? null,
      c.body,
      c.team ? 1 : 0,
      ago(c.daysAgo),
    );
    count++;
    for (const r of c.replies ?? []) {
      await insertComment.get(
        id,
        top!.id,
        r.by,
        uid[r.by] ?? null,
        r.body,
        r.team ? 1 : 0,
        ago(r.daysAgo),
      );
      count++;
    }
  }
  commentsTotal += count;
  await db
    .query("UPDATE posts SET vote_count = ?, comment_count = ? WHERE id = ?")
    .run(p.votes, count, id);
}

const postId = (title: string) => postIds[POSTS.findIndex((p) => p.title === title)];

await db
  .query(
    "INSERT INTO post_notes (post_id, author_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?)",
  )
  .run(
    postId("Single sign-on with Okta"),
    uid[ava],
    ava,
    "Three enterprise prospects have asked about SSO this quarter. Worth scoping SAML first.",
    ago(10),
  );

const TASKS = [
  {
    title: "Ship dark mode beta",
    description: "Finish remaining screens and settings toggle, then ship behind a flag.",
    status: "in_progress",
    priority: "high",
    health: "on_track",
    creator: ava,
    manager: ava,
    members: [marcus],
    due: 7,
    posts: ["Dark mode for the whole app"],
  },
  {
    title: "Design public roadmap",
    description: "Mockups for the customer-facing roadmap, including mobile.",
    status: "in_progress",
    priority: "urgent",
    health: "at_risk",
    creator: ava,
    manager: ava,
    members: [ava, priya],
    due: 3,
    posts: ["Roadmap view for customers"],
  },
  {
    title: "Build Slack integration",
    description: "Outgoing webhook per board, message template, test mode.",
    status: "todo",
    priority: "medium",
    health: "",
    creator: priya,
    manager: priya,
    members: [priya],
    due: 21,
    posts: ["Slack notifications when a post changes status"],
  },
  {
    title: "Fix stale vote count",
    description: "Stop the optimistic update from being overwritten.",
    status: "in_progress",
    priority: "high",
    health: "on_track",
    creator: marcus,
    manager: marcus,
    members: [marcus],
    due: 2,
    posts: ["Vote count does not update until refresh"],
  },
  {
    title: "Scope SAML SSO",
    description: "Estimate effort and pick a library.",
    status: "blocked",
    priority: "medium",
    health: "delayed",
    creator: ava,
    manager: ava,
    members: [],
    due: -4,
    blockedReason: "Waiting on a decision about the enterprise plan.",
    posts: ["Single sign-on with Okta"],
  },
  {
    title: "Ship keyboard shortcuts",
    description: "",
    status: "done",
    priority: "low",
    health: "",
    creator: marcus,
    manager: marcus,
    members: [marcus],
    due: -50,
    posts: ["Keyboard shortcuts for triage"],
  },
];

const insertTask = db.query<{ id: number }>(
  `INSERT INTO tasks (title, description, status, priority, health, creator_id, creator_name,
                      manager_id, due_date, blocked_reason, created_at, updated_at, completed_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const dateOnly = (days: number) => new Date((now + days * DAY) * 1000).toISOString().slice(0, 10);
const taskIds: Record<string, number> = {};

for (const t of TASKS) {
  const created = ago(14);
  const row = await insertTask.get(
    t.title,
    t.description,
    t.status,
    t.priority,
    t.health,
    uid[t.creator],
    t.creator,
    uid[t.manager],
    dateOnly(t.due),
    t.blockedReason ?? "",
    created,
    ago(1),
    t.status === "done" ? ago(50) : null,
  );
  taskIds[t.title] = row!.id;
  for (const m of t.members) {
    await db
      .query("INSERT INTO task_members (task_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .run(row!.id, uid[m]);
  }
  for (const p of t.posts) {
    await db
      .query("INSERT INTO task_posts (task_id, post_id) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .run(row!.id, postId(p));
  }
  await db
    .query(
      `INSERT INTO task_activity (task_id, author_id, author_name, kind, body, value, created_at)
       VALUES (?, ?, ?, 'status', '', ?, ?)`,
    )
    .run(row!.id, uid[t.creator], t.creator, t.status, ago(5));
}
await db
  .query(
    `INSERT INTO task_activity (task_id, author_id, author_name, kind, body, created_at)
     VALUES (?, ?, ?, 'comment', ?, ?)`,
  )
  .run(
    taskIds["Design public roadmap"],
    uid[priya],
    priya,
    "First pass of the list view is ready for review.",
    ago(2),
  );
await db
  .query("INSERT INTO task_blockers (task_id, blocker_id) VALUES (?, ?) ON CONFLICT DO NOTHING")
  .run(taskIds["Ship dark mode beta"], taskIds["Design public roadmap"]);

const ENTRIES = [
  {
    title: "Keyboard shortcuts for triage",
    body: "<p>You can now triage without touching the mouse. Press <strong>?</strong> in the dashboard to see every shortcut.</p>",
    markdown:
      "You can now triage without touching the mouse. Press **?** in the dashboard to see every shortcut.",
    author: marcus,
    daysAgo: 52,
    post: "Keyboard shortcuts for triage",
    sections: [["New", "J/K to move between posts, 1-5 to set status."]],
    contributors: [marcus],
  },
  {
    title: "Fixes and polish",
    body: "<p>A round of smaller fixes based on your feedback.</p>",
    markdown: "A round of smaller fixes based on your feedback.",
    author: priya,
    daysAgo: 33,
    post: "Notification emails link to localhost",
    sections: [
      ["Fixed", "Notification emails now link to your public URL."],
      ["Changed", "The post list loads faster on large boards."],
    ],
    contributors: [priya, marcus],
  },
  {
    title: "Screenshots in posts",
    body: "<p>Paste or drag an image straight into a post. No more describing layouts in words.</p>",
    markdown: "Paste or drag an image straight into a post. No more describing layouts in words.",
    author: priya,
    daysAgo: 70,
    post: "Allow attaching screenshots to posts",
    sections: [["New", "Image uploads in post bodies and comments."]],
    contributors: [priya],
  },
  {
    title: "Dark mode is coming",
    body: "<p>Dark mode is in progress and will arrive in an upcoming release.</p>",
    markdown: "Dark mode is in progress and will arrive in an upcoming release.",
    author: ava,
    daysAgo: -7,
    post: "Dark mode for the whole app",
    sections: [],
    contributors: [marcus],
    scheduled: true,
  },
  {
    title: "Roadmap preview (draft)",
    body: "<p>Working notes for the roadmap announcement.</p>",
    markdown: "Working notes for the roadmap announcement.",
    author: ava,
    daysAgo: 1,
    post: "Roadmap view for customers",
    sections: [],
    contributors: [ava],
    draft: true,
  },
];

const insertEntry = db.query<{ id: number }>(
  `INSERT INTO changelog_entries (title, body, body_markdown, author_id, author_name,
                                  published_at, announced_at, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const entryIds: number[] = [];

for (const e of ENTRIES) {
  const at = ago(e.daysAgo);
  const published = e.draft ? null : at;
  const announced = e.draft || e.scheduled ? null : at;
  const row = await insertEntry.get(
    e.title,
    e.body,
    e.markdown,
    uid[e.author],
    e.author,
    published,
    announced,
    e.draft ? at : Math.min(at, now),
    Math.min(at, now),
  );
  entryIds.push(row!.id);
  await db
    .query("INSERT INTO changelog_posts (entry_id, post_id, position) VALUES (?, ?, 0)")
    .run(row!.id, postId(e.post));
  for (const [i, [label, body]] of e.sections.entries()) {
    await db
      .query("INSERT INTO changelog_sections (entry_id, label, body, position) VALUES (?, ?, ?, ?)")
      .run(row!.id, label, body, i);
  }
  for (const [i, name] of e.contributors.entries()) {
    await db
      .query("INSERT INTO changelog_contributors (entry_id, user_id, position) VALUES (?, ?, ?)")
      .run(row!.id, uid[name], i);
  }
}

const reactions: [number, string, string][] = [
  [0, "Jonas Weber", "rocket"],
  [0, "Sofia Alvarez", "up"],
  [0, "Tom Okafor", "party"],
  [0, "Priya Nair", "heart"],
  [1, "Jonas Weber", "up"],
  [1, "Tom Okafor", "up"],
  [2, "Sofia Alvarez", "heart"],
  [2, "Jonas Weber", "party"],
];
for (const [i, name, reaction] of reactions) {
  await db
    .query(
      "INSERT INTO changelog_reactions (entry_id, user_id, reaction) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .run(entryIds[i], uid[name], reaction);
}
await db
  .query(
    `INSERT INTO changelog_comments (entry_id, author_id, author_name, body, is_team, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
  )
  .run(entryIds[0], uid["Jonas Weber"], "Jonas Weber", "Huge time saver, thank you!", ago(51));

const nUser = uid[ava];
await db
  .query(
    `INSERT INTO notifications (user_id, kind, actor_name, title, excerpt, path, read_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  .run(
    nUser,
    "comment",
    "Tom Okafor",
    "Single sign-on with Okta",
    "Any update on timing? Our security review is next month.",
    `/post/${postId("Single sign-on with Okta")}`,
    null,
    ago(0, 3),
  );

console.log(
  `Seeded ${POSTS.length} posts, ${commentsTotal} comments, ${votesTotal} votes, ` +
    `${TASKS.length} tasks, ${ENTRIES.length} changelog entries, ${PEOPLE.length} users.`,
);
console.log(`Sign in as ava@demo.usercue.test (owner) with password "${PASSWORD}".`);
process.exit(0);
