import { useSyncExternalStore } from "react";

const KEY = "usercue:cookies";

export type Consent = "granted" | "denied" | "seen" | null;

function read(): Consent {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === "granted" || stored === "denied") return stored;
    return stored === "1" ? "seen" : null;
  } catch {
    return null;
  }
}

let current: Consent = read();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setConsent(value: Exclude<Consent, null>) {
  current = value;
  try {
    localStorage.setItem(KEY, value === "seen" ? "1" : value);
  } catch {
    current = value;
  }
  emit();
}

export function resetConsent() {
  current = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    current = null;
  }
  emit();
}

export const useConsent = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
