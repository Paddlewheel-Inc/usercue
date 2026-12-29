import { type AutomodAction, type AutomodTarget, stripHtml } from "@usercue/shared";
import type { Context } from "hono";
import { db } from "./db";
import type { AppEnv } from "./middleware";
import { createReport } from "./reports";
import { hasPermission } from "./roles";

const DEFAULT_PATTERNS = [
  "\\b(mother)?f+u+c+k+\\w*",
  "\\b(bull)?s+h+i+t+(s|ty|ter|head|heads)?\\b",
  "\\bb+i+t+c+h+(es|y)?\\b",
  "\\bcunts?\\b",
  "\\b(ass|arse)holes?\\b",
  "\\bwank(er|ers|ing)?\\b",
  "\\bdickheads?\\b",
  "\\bn+i+g+g+(e+r+|a+)s?\\b",
  "\\bfag+ots?\\b",
  "\\bretard(s|ed)?\\b",
  "\\bkikes?\\b",
  "\\btrann(y|ies)\\b",
  "\\b(kill yourself|kys)\\b",
  "\\bfree (discord )?nitro\\b",
];

interface StoredRule {
  pattern: string;
  action: AutomodAction;
}

const enabledRules = db.query<StoredRule>(
  `SELECT pattern, action FROM automod_rules
   WHERE enabled = 1 AND applies_to IN ('all', ?) ORDER BY id`,
);
const defaultsOn = db.query<{ automod_defaults: number }>(
  "SELECT automod_defaults FROM workspace WHERE id = 1",
);
const matchRules = db.query<StoredRule>(
  `SELECT r.pattern, r.action
   FROM jsonb_to_recordset($rules::text::jsonb) AS r(pattern text, expression text, action text)
   WHERE $text::text ~* r.expression
   ORDER BY r.action = 'block' DESC
   LIMIT 1`,
);
const tryPattern = db.query<{ broad: boolean }>(
  `SELECT '' ~* $pattern::text OR (
     SELECT COUNT(*) FROM jsonb_array_elements_text($samples::text::jsonb) AS sample(message)
     WHERE sample.message ~* $pattern::text
   ) >= 3 AS broad`,
);

const ORDINARY_MESSAGES = JSON.stringify([
  "Add a dark theme to the settings page",
  "The search box is slow on my phone",
  "Thanks, this works well for our team",
  "Could you sort comments by newest first",
  "Login button does nothing when I click it",
  "Please let us export our data as a file",
]);

const HIDDEN = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

// Postgres runs the match because a statement timeout can stop a slow pattern. It spells \b as \y.
const toExpression = (pattern: string) =>
  pattern.replace(/\\([\s\S])/g, (match, char: string) =>
    char === "b" ? "\\y" : char === "B" ? "\\Y" : match,
  );

const limited = <T>(run: () => Promise<T>, milliseconds = 500) =>
  db.transaction(async () => {
    await db.exec(`SET LOCAL statement_timeout = ${milliseconds}`);
    return run();
  });

const unwrapPattern = (value: string) => /^\/(.+)\/[a-z]*$/s.exec(value)?.[1] ?? value;

export async function readPattern(value: string) {
  const pattern = unwrapPattern(value.trim());
  try {
    const row = await limited(() =>
      tryPattern.get({ pattern: toExpression(pattern), samples: ORDINARY_MESSAGES }),
    );
    if (row?.broad) return { error: "That pattern matches most messages. Make it more specific." };
  } catch {
    return { error: "That pattern isn't valid. Check its brackets and symbols, then try again." };
  }
  return { pattern };
}

const linkTargets = (html: string) =>
  [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");

const findMatch = (rules: StoredRule[], text: string, milliseconds?: number) =>
  limited(
    () =>
      matchRules.get({
        rules: JSON.stringify(
          rules.map((rule) => ({ ...rule, expression: toExpression(rule.pattern) })),
        ),
        text,
      }),
    milliseconds,
  );

async function matchOneByOne(rules: StoredRule[], text: string) {
  const blockFirst = rules.toSorted(
    (a, b) => Number(b.action === "block") - Number(a.action === "block"),
  );
  for (const rule of blockFirst) {
    try {
      const match = await findMatch([rule], text, 50);
      if (match) return match;
    } catch (error) {
      console.error(
        `automod skipped the pattern ${rule.pattern}`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return null;
}

export async function matchAutomod(target: Exclude<AutomodTarget, "all">, parts: string[]) {
  const rules = await enabledRules.all(target);
  if ((await defaultsOn.get())?.automod_defaults === 1) {
    rules.push(...DEFAULT_PATTERNS.map((pattern) => ({ pattern, action: "block" as const })));
  }
  if (!rules.length) return null;
  const text = parts
    .flatMap((part) => [stripHtml(part), ...linkTargets(part)])
    .join("\n")
    .normalize("NFKC")
    .replace(HIDDEN, "");
  try {
    return (await findMatch(rules, text)) ?? null;
  } catch {
    return matchOneByOne(rules, text);
  }
}

export async function checkAutomod(
  c: Context<AppEnv>,
  target: Exclude<AutomodTarget, "all">,
  parts: string[],
) {
  if (hasPermission(c.get("user")?.permissions, "skip_automod")) return null;
  return matchAutomod(target, parts);
}

export const automodRefusal = (c: Context<AppEnv>) =>
  c.json(
    {
      error:
        "This wasn't posted because it contains something this workspace doesn't allow. Edit it and try again.",
    },
    400,
  );

export async function reportAutomod(postId: number, commentId: number | null, match: StoredRule) {
  await createReport({
    postId,
    commentId,
    reporterKey: "automod",
    reporterId: null,
    reporterName: "Automod",
    reason: "inappropriate",
    details: `Matched ${match.pattern}`,
  });
}
