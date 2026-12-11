import { searchTerms, similarThreshold } from "@usercue/shared";
import { db } from "./db";
import { postVisibleSql, type Viewer, viewerParams } from "./visibility";

const RESULT_LIMIT = 5;

interface SimilarRow {
  id: number;
  title: string;
  status: string;
  vote_count: number;
  board: string;
  hits: number;
}

const findSimilar = db.query<SimilarRow>(
  `WITH matches AS MATERIALIZED (
     SELECT p.id, p.title, p.status, p.vote_count, b.slug AS board,
            to_tsvector('english', p.title || ' ' || p.body) AS document
     FROM posts p
     JOIN boards b ON b.id = p.board_id
     WHERE to_tsvector('english', p.title || ' ' || p.body) @@ to_tsquery('english', $any)
       AND ${postVisibleSql("p", "b")}
   )
   SELECT m.id, m.title, m.status, m.vote_count, m.board,
          (SELECT COUNT(*)::int
           FROM unnest(string_to_array($terms::text, ',')) AS t(term)
           WHERE m.document @@ to_tsquery('english', t.term || ':*')) AS hits
   FROM matches m
   ORDER BY hits DESC, m.vote_count DESC, m.id DESC
   LIMIT 20`,
);

export async function similarPosts(text: string, viewer: Viewer) {
  const terms = searchTerms(text);
  if (terms.length === 0) return [];
  const rows = await findSimilar.all({
    ...viewerParams(viewer),
    terms: terms.join(","),
    any: terms.map((term) => `${term}:*`).join(" | "),
  });
  const threshold = similarThreshold(terms.length);
  return rows
    .filter((row) => row.hits >= threshold)
    .slice(0, RESULT_LIMIT)
    .map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      voteCount: row.vote_count,
      board: row.board,
    }));
}
