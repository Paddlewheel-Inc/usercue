import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export const useRecap = (year: number | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["recap", year ?? "latest"],
    queryFn: () => unwrap(api.recap.$get({ query: year ? { year: String(year) } : {} })),
    enabled,
    retry: false,
  });

export function recapYearNow(now = new Date()): number | null {
  const month = now.getMonth();
  if (month === 11) return now.getFullYear();
  if (month === 0) return now.getFullYear() - 1;
  return null;
}
