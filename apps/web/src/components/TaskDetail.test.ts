import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { ApiError } from "../lib/api";
import { TaskDetail } from "./TaskDetail";

const task = {
  id: 3,
  title: "Ship dark mode",
  description: "",
  status: "todo",
  priority: null,
  dueDate: null,
  health: null,
  manager: null,
  members: [],
  tags: [],
  posts: [],
  subtaskList: [],
  subtasks: { done: 0, total: 0 },
  activity: [],
  blocking: [],
  blockedBy: [],
  canDelete: true,
  createdAt: 1_765_000_000,
  creatorName: "Ava",
  overdue: false,
  parentId: null,
  parentTitle: null,
};

function render(error: Error) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  client.setQueryData(["me"], { user: { id: 1, name: "Ava", staff: true, permissions: [] } });
  client.setQueryData(["task", 3], task);
  client
    .getQueryCache()
    .find({ queryKey: ["task", 3] })
    ?.setState({ status: "error", error });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/admin/tasks/3",
      children: createElement(
        QueryClientProvider,
        { client },
        createElement(TaskDetail, { id: 3, onDeleted: () => {} }),
      ),
    }),
  );
  client.clear();
  return html;
}

test("a failed refresh keeps the open task and its edits on screen", () => {
  const html = render(new TypeError("Failed to fetch"));
  expect(html).toContain("Ship dark mode");
  expect(html).not.toContain("Task not found");
});

test("a task someone else deleted says so", () => {
  const html = render(new ApiError("Task not found", 404));
  expect(html).toContain("Task not found");
  expect(html).not.toContain("Ship dark mode");
});
