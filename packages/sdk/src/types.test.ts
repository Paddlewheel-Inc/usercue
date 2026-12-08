import { expect, test } from "bun:test";
import type * as server from "../../shared/src/index";
import type * as sdk from "./types.js";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

function same<A, B>(value: Same<A, B>) {
  return value;
}

// `bun run typecheck` fails here when the server's unions change and the SDK's do not.
test("the SDK's unions match the server's", () => {
  const checks = [
    same<sdk.Permission, server.Permission>(true),
    same<sdk.StatusCategory, server.BuiltinStatus>(true),
    same<sdk.PostSort, server.Sort>(true),
    same<sdk.PostVisibility, server.PostVisibility>(true),
    same<sdk.BoardVisibility, server.BoardVisibility>(true),
    same<sdk.FieldKind, server.FieldKind>(true),
    same<sdk.FieldValue, server.FieldValue>(true),
    same<sdk.PriorityLevel, server.PriorityLevel>(true),
    same<sdk.TaskStatus, server.TaskStatus>(true),
    same<sdk.TaskPriority, server.TaskPriority>(true),
    same<sdk.TaskHealth, server.Health>(true),
    same<sdk.ReportReason, server.ReportReason>(true),
    same<sdk.ChangelogPublicationStatus, server.ChangelogPublicationStatus>(true),
    same<sdk.ChangelogReaction, server.ChangelogReaction>(true),
    same<sdk.WebhookEvent, server.WebhookEvent | "ping">(true),
    same<sdk.BoardField, server.BoardField>(true),
    same<sdk.PostFieldValue, server.PostFieldValue>(true),
    same<sdk.BoardForm["requirements"], server.PostRequirements>(true),
  ];
  expect(checks.every(Boolean)).toBe(true);
});
