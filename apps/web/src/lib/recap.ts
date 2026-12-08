import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { useMe } from "./queries";

// Keyed by person, so signing in as someone else never shows the last person's recap.
export function useRecap(year: number | undefined, enabled: boolean) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["recap", me?.user?.id ?? null, year ?? "latest"],
    queryFn: () => unwrap(api.recap.$get({ query: year ? { year: String(year) } : {} })),
    enabled: enabled && Boolean(me?.user),
    retry: false,
  });
}

export function recapYearNow(now = new Date()): number | null {
  const month = now.getMonth();
  if (month === 11) return now.getFullYear();
  if (month === 0) return now.getFullYear() - 1;
  return null;
}
