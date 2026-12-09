import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export const HEALTH_KEY = ["settings-health"] as const;

export type HealthCheck = Awaited<ReturnType<typeof fetchHealth>>["checks"][number];

const fetchHealth = () => unwrap(api.settings.health.$get());

export function useHealth() {
  return useQuery({ queryKey: HEALTH_KEY, queryFn: fetchHealth });
}
