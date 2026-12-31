import { useQueryClient } from "@tanstack/react-query";
import { LIVE_AREAS, LIVE_PATH, type LiveArea } from "@usercue/shared";
import { useEffect } from "react";
import { useMe } from "./queries";

const KEYS: Record<LiveArea, string[]> = {
  posts: [
    "posts",
    "post",
    "counts",
    "post-authors",
    "voters",
    "vote-budget",
    "triage",
    "changelog",
    "notifications",
    "reports",
    "report-count",
  ],
  changelog: ["changelog", "post", "notifications"],
  tags: ["tags", "posts", "post", "tasks", "task"],
  boards: ["boards", "posts", "post", "counts"],
  workflow: ["workflow", "posts", "post", "counts"],
  tasks: ["tasks", "task", "notifications"],
  "staff-page": ["staff-page", "me"],
  reports: ["reports", "report-count", "notifications"],
};

export function liveKeys(areas: Iterable<LiveArea>, hidden: boolean): string[] {
  const keys = new Set([...areas].flatMap((area) => KEYS[area] ?? []));
  if (!hidden) return [...keys];
  return keys.has("notifications") ? ["notifications"] : [];
}

export function useLiveUpdates() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const enabled = me?.liveUpdates;

  useEffect(() => {
    if (!enabled) return;
    const url = `${window.location.origin.replace(/^http/, "ws")}${LIVE_PATH}`;
    const changed = new Set<LiveArea>();
    let socket: WebSocket;
    let flush: number | undefined;
    let retry: number | undefined;
    let delay = 1000;
    let dropped = false;

    function refresh() {
      window.clearTimeout(flush);
      flush = undefined;
      const hidden = document.visibilityState === "hidden";
      for (const key of liveKeys(changed, hidden)) void qc.invalidateQueries({ queryKey: [key] });
      if (!hidden) changed.clear();
    }

    function queue(area: LiveArea) {
      changed.add(area);
      flush ??= window.setTimeout(refresh, 300 + Math.random() * 700);
    }

    function connect() {
      socket = new WebSocket(url);
      socket.onopen = () => {
        delay = 1000;
        if (dropped) LIVE_AREAS.forEach(queue);
      };
      socket.onmessage = (event) => queue(JSON.parse(event.data).area);
      socket.onclose = () => {
        dropped = true;
        retry = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30_000);
      };
    }

    connect();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      socket.onclose = null;
      socket.close();
      window.clearTimeout(flush);
      window.clearTimeout(retry);
    };
  }, [qc, enabled]);
}
