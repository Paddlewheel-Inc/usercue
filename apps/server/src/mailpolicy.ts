import { db } from "./db";

export const EMAIL_KINDS = ["status", "shipped", "comment", "mention", "digest", "invite"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const EMAIL_KIND_DETAILS: Record<EmailKind, { label: string; description: string }> = {
  status: {
    label: "Status changes",
    description: "A suggestion someone follows moves to a new status.",
  },
  shipped: { label: "Shipped", description: "A suggestion someone follows or voted for ships." },
  comment: { label: "Team replies", description: "The team comments on a followed suggestion." },
  mention: { label: "Mentions", description: "Someone is mentioned in a comment." },
  digest: { label: "Weekly digest", description: "The weekly summary for staff." },
  invite: { label: "Staff invites", description: "Invitations to join the workspace." },
};

interface PolicyRow {
  disabled_kinds: string;
}

const readPolicy = db.query<PolicyRow>("SELECT disabled_kinds FROM email_policy WHERE id = 1");
const ensurePolicy = db.query(
  "INSERT INTO email_policy (id) VALUES (1) ON CONFLICT (id) DO NOTHING",
);
const writeKinds = db.query("UPDATE email_policy SET disabled_kinds = ? WHERE id = 1");

function parseKinds(value: string): EmailKind[] {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return EMAIL_KINDS.filter((kind) => parsed.includes(kind));
  } catch {
    return [];
  }
}

async function policyRow(): Promise<PolicyRow> {
  const row = await readPolicy.get();
  if (row) return row;
  await ensurePolicy.run();
  return (await readPolicy.get()) ?? { disabled_kinds: "[]" };
}

export async function disabledKinds(): Promise<EmailKind[]> {
  return parseKinds((await policyRow()).disabled_kinds);
}

export async function emailKindEnabled(kind: EmailKind): Promise<boolean> {
  return !(await disabledKinds()).includes(kind);
}

export async function setEnabledKinds(enabled: Partial<Record<EmailKind, boolean>>) {
  const current = new Set(await disabledKinds());
  for (const kind of EMAIL_KINDS) {
    const value = enabled[kind];
    if (value === true) current.delete(kind);
    if (value === false) current.add(kind);
  }
  await ensurePolicy.run();
  await writeKinds.run(JSON.stringify(EMAIL_KINDS.filter((kind) => current.has(kind))));
}

export async function emailPolicySnapshot() {
  const off = await disabledKinds();
  return {
    kinds: EMAIL_KINDS.map((kind) => ({
      id: kind,
      ...EMAIL_KIND_DETAILS[kind],
      enabled: !off.includes(kind),
    })),
  };
}
