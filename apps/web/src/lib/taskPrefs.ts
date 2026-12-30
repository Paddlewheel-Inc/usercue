import type { TaskPriority } from "@usercue/shared";
import { useCallback, useState } from "react";

export type TaskScope = "mine" | "everyone" | "unowned";
export type TaskView = "list" | "board" | "timeline";
export type TaskGroup = "status" | "priority" | "manager" | "due" | "none";

export interface TaskPrefs {
  scope: TaskScope;
  view: TaskView;
  group: TaskGroup;
  priority: TaskPriority | "";
  tag: number;
  finished: boolean;
  cancelled: boolean;
  subtasks: boolean;
  q: string;
}

const KEY = "usercue.tasks.prefs";

const DEFAULTS: TaskPrefs = {
  scope: "mine",
  view: "list",
  group: "status",
  priority: "",
  tag: 0,
  finished: false,
  cancelled: false,
  subtasks: true,
  q: "",
};

function load(): TaskPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<TaskPrefs>;
    return { ...DEFAULTS, ...saved, q: "" };
  } catch {
    return DEFAULTS;
  }
}

export function useTaskPrefs(): [TaskPrefs, (patch: Partial<TaskPrefs>) => void] {
  const [prefs, setPrefs] = useState(load);
  const update = useCallback((patch: Partial<TaskPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...next, q: "" }));
      } catch {}
      return next;
    });
  }, []);
  return [prefs, update];
}
