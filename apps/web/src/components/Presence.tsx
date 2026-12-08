import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { api, unwrap } from "../lib/api";
import { useMe } from "../lib/queries";

const NONE: ReadonlySet<number> = new Set();

export const PresenceContext = createContext<ReadonlySet<number>>(NONE);

/** Looks up which of these people chose to show they're online and were active recently. */
export function usePresence(ids: (number | null | undefined)[]): ReadonlySet<number> {
  const { data: me } = useMe();
  const list = [...new Set(ids.filter((id): id is number => typeof id === "number" && id > 0))]
    .sort((a, b) => a - b)
    .slice(0, 100);
  const { data } = useQuery({
    queryKey: ["presence", list],
    queryFn: () => unwrap(api.presence.$get({ query: { ids: list.join(",") } })),
    enabled: Boolean(me?.onlineIndicators) && list.length > 0,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  // A disabled query keeps its last answer, so check the setting here too.
  return me?.onlineIndicators && data ? new Set(data.online) : NONE;
}

export function useOnline(id: number | null | undefined) {
  const online = useContext(PresenceContext);
  return id != null && online.has(id);
}
