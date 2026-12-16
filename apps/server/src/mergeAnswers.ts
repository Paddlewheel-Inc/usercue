import { createHash } from "node:crypto";
import { db } from "./db";

interface Difference {
  key: string;
  label: string;
  original: string;
  kept: string;
}

const matchingFields = `
 WITH matches AS (
   SELECT f.id, f.label,s.value,
    (SELECT min(dest.id) FROM board_fields dest
     WHERE dest.board_id=p.board_id AND (dest.id=f.id OR
       (f.board_id<>p.board_id AND (dest.label,dest.kind,dest.options,dest.staff_only)
       = (f.label,f.kind,f.options,f.staff_only))) HAVING count(*)=1) AS destination
   FROM post_field_values s JOIN board_fields f ON f.id=s.field_id
   JOIN posts p ON p.id=$target WHERE s.post_id=$source
 ), mapped AS (
   SELECT id,label,value,CASE WHEN count(*) OVER (PARTITION BY destination)=1 THEN destination END AS field
   FROM matches
 )`;

const conflicts = db.query<Difference>(`${matchingFields}
 SELECT 'field:'||m.id AS key, m.label, m.value AS original, coalesce(t.value,'No matching field') AS kept
 FROM mapped m LEFT JOIN post_field_values t ON t.post_id=$target AND t.field_id=m.field
 WHERE m.field IS NULL OR t.value<>m.value
 UNION ALL
 SELECT 'test:'||s.voter_key, 'Testing response',
   s.answer||' '||s.comment, t.answer||' '||t.comment
 FROM post_validations s JOIN post_validations t ON t.post_id=$target AND t.voter_key=s.voter_key
 WHERE s.post_id=$source AND (s.answer,s.comment) IS DISTINCT FROM (t.answer,t.comment)
 UNION ALL
 SELECT 'card', 'Project card',
   concat_ws(' ',s.provider,s.external_id,s.url),concat_ws(' ',t.provider,t.external_id,t.url)
 FROM pm_links s JOIN pm_links t ON t.post_id=$target
 WHERE s.post_id=$source AND (s.provider,s.external_id,s.url) IS DISTINCT FROM (t.provider,t.external_id,t.url)
 ORDER BY key`);

const moveAnswers = db.query(`${matchingFields}
 INSERT INTO post_field_values(post_id,field_id,value)
 SELECT $target,field,value FROM mapped WHERE field IS NOT NULL ON CONFLICT DO NOTHING`);
const moveTests = db.query(`
 UPDATE post_validations s SET post_id=$target WHERE s.post_id=$source AND NOT EXISTS
 (SELECT 1 FROM post_validations t WHERE t.post_id=$target AND t.voter_key=s.voter_key)`);

export const mergeHistory = db.query<{
  source_id: number;
  label: string;
  original: string;
  kept: string;
}>("SELECT source_id,label,original,kept FROM post_merge_history WHERE post_id=? ORDER BY id DESC");

export async function mergeAnswers(source: number, target: number, approved: string[]) {
  for (const table of ["post_field_values", "post_validations", "pm_links"]) {
    await db
      .query(`SELECT post_id FROM ${table} WHERE post_id IN (?,?) FOR UPDATE`)
      .all(source, target);
  }
  const differences = await conflicts.all({ source, target });
  const review = differences.map(({ key, label, original, kept }) => ({
    id: createHash("sha256")
      .update(JSON.stringify([source, target, key, label, original, kept]))
      .digest("hex"),
    label,
    original,
    kept,
  }));
  if (review.some((item) => !approved.includes(item.id))) return review;
  await db.query("UPDATE post_merge_history SET post_id=? WHERE post_id=?").run(target, source);
  for (const item of review) {
    await db
      .query(
        "INSERT INTO post_merge_history(post_id,source_id,label,original,kept) VALUES(?,?,?,?,?)",
      )
      .run(target, source, item.label, item.original, item.kept);
  }
  await moveAnswers.run({ source, target });
  await moveTests.run({ source, target });
  return null;
}
