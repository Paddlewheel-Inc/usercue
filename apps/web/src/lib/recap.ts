import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { useMe } from "./queries";

export function useRecap(year: number | undefined, enabled: boolean) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["recap", me?.user?.id ?? null, year ?? "latest"],
    queryFn: () => unwrap(api.recap.$get({ query: year ? { year: String(year) } : {} })),
    enabled: enabled && Boolean(me?.user),
    retry: false,
  });
}

export type RecapData = NonNullable<ReturnType<typeof useRecap>["data"]>;
