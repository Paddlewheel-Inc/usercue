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

type RecapNotice = "new" | "seen" | "dismissed";

const noticeKey = (userId: number, year: number) => `usercue-recap-${userId}-${year}`;

export function recapNotice(userId: number, year: number): RecapNotice {
  try {
    const value = localStorage.getItem(noticeKey(userId, year));
    return value === "seen" || value === "dismissed" ? value : "new";
  } catch {
    return "seen";
  }
}

export function markRecapNotice(userId: number, year: number, state: "seen" | "dismissed") {
  try {
    if (state === "seen" && recapNotice(userId, year) === "dismissed") return;
    localStorage.setItem(noticeKey(userId, year), state);
  } catch {}
}

export function dismissShownRecap(userId: number, shownYear: number, openYear: number | null) {
  if (shownYear === openYear) markRecapNotice(userId, shownYear, "dismissed");
}
