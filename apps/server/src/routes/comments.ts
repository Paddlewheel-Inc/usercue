import { Hono } from "hono";
import * as v from "valibot";
import { db } from "../db";
import type { AppEnv } from "../middleware";
import { vValidator } from "../validator";
import { postVisibleSql, viewerOf, viewerParams } from "../visibility";
import { COMMENT_SELECT, type CommentListRow, serializeComment } from "./posts";

const numberParam = (min: number, max: number) =>
  v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(min), v.maxValue(max));

const listQuery = v.object({
  postId: v.optional(numberParam(1, Number.MAX_SAFE_INTEGER)),
  authorId: v.optional(numberParam(1, Number.MAX_SAFE_INTEGER)),
  since: v.optional(numberParam(0, Number.MAX_SAFE_INTEGER), "0"),
  limit: v.optional(numberParam(1, 200), "200"),
  offset: v.optional(numberParam(0, 2_147_483_647), "0"),
});

const listComments = db.query<CommentListRow>(
  `${COMMENT_SELECT}
   JOIN posts p ON p.id = c.post_id
   JOIN boards b ON b.id = p.board_id
   WHERE ${postVisibleSql("p", "b")}
     AND ($post::int IS NULL OR c.post_id = $post::int)
     AND ($author::int IS NULL OR c.author_id = $author::int)
     AND c.created_at >= $since::bigint
   ORDER BY c.created_at, c.id
   LIMIT $limit::int OFFSET $offset::int`,
);

export const comments = new Hono<AppEnv>().get("/", vValidator("query", listQuery), async (c) => {
  const { postId, authorId, since, limit, offset } = c.req.valid("query");
  const rows = await listComments.all({
    ...viewerParams(viewerOf(c)),
    post: postId ?? null,
    author: authorId ?? null,
    since,
    limit,
    offset,
  });
  return c.json(rows.map((row) => ({ ...serializeComment(row), postId: row.post_id })));
});
