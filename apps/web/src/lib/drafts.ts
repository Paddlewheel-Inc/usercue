import { useEffect, useRef, useState } from "react";

const PREFIX = "usercue:draft:";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface Stored<T> {
  savedAt: number;
  value: T;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readDraft<T>(key: string): T | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored<T>;
    if (!parsed || typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      store.removeItem(PREFIX + key);
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}

export function writeDraft<T>(key: string, value: T) {
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), value }));
  } catch {}
}

export function clearDraft(key: string) {
  try {
    storage()?.removeItem(PREFIX + key);
  } catch {}
}

// on sign-out, so the next person on a shared computer doesn't see unsent posts and comments
export function clearAllDrafts() {
  const store = storage();
  if (!store) return;
  try {
    const keys = Array.from({ length: store.length }, (_, index) => store.key(index));
    for (const key of keys) if (key?.startsWith(PREFIX)) store.removeItem(key);
  } catch {}
}

export function useDraft<T>({
  key,
  value,
  isEmpty,
  restore,
}: {
  key: string;
  value: T;
  isEmpty: (value: T) => boolean;
  restore: (value: T) => void;
}) {
  const [restored, setRestored] = useState(false);
  const loaded = useRef<string | null>(null);
  const skip = useRef(false);
  const latest = useRef({ isEmpty, restore });
  latest.current = { isEmpty, restore };

  useEffect(() => {
    if (loaded.current === key) return;
    loaded.current = key;
    skip.current = true;
    const draft = readDraft<T>(key);
    if (draft !== null && !latest.current.isEmpty(draft)) {
      latest.current.restore(draft);
      setRestored(true);
    } else {
      setRestored(false);
    }
  }, [key]);

  useEffect(() => {
    if (skip.current) {
      skip.current = false;
      return;
    }
    if (loaded.current !== key) return;
    if (latest.current.isEmpty(value)) clearDraft(key);
    else writeDraft(key, value);
  }, [key, value]);

  return {
    restored,
    clear() {
      clearDraft(key);
      setRestored(false);
    },
  };
}
