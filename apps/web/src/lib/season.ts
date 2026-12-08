import { activeSeason, type Season } from "@usercue/shared";
import { createContext, useContext, useSyncExternalStore } from "react";
import { useMe } from "./queries";

const KEY = "usercue-seasonal";
const listeners = new Set<() => void>();

function hiddenByVisitor(): boolean {
  try {
    return localStorage.getItem(KEY) === "off";
  } catch {
    return false;
  }
}

export function setSeasonalHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(KEY, "off");
    else localStorage.removeItem(KEY);
  } catch {}
  for (const listener of listeners) listener();
}

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

export interface SeasonState {
  season: Season | null;
  hats: boolean;
  effects: boolean;
  hidden: boolean;
}

export function useSeasonState(): SeasonState {
  const { data: me } = useMe();
  const hidden = useSyncExternalStore(subscribe, hiddenByVisitor, () => false);
  const season = activeSeason(me?.season.theme ?? "off");
  const on = season !== null && !hidden;
  return {
    season,
    hats: on && Boolean(me?.season.hats),
    effects: on && Boolean(me?.season.effects),
    hidden,
  };
}

export const SeasonContext = createContext<Season | null>(null);

export function useHatSeason(): Season | null {
  return useContext(SeasonContext);
}
