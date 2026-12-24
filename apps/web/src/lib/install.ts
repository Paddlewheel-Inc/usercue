import { useSyncExternalStore } from "react";

interface InstallEvent extends Event {
  prompt: () => Promise<unknown>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: InstallEvent;
  }
}

const KEY = "usercue:install";

let pending: InstallEvent | null = null;
let dismissed = readDismissed();
const listeners = new Set<() => void>();

function readDismissed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pending = event;
    emit();
  });
  window.addEventListener("appinstalled", dismissInstall);
}

export function dismissInstall() {
  dismissed = true;
  pending = null;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    dismissed = true;
  }
  emit();
}

export async function promptInstall() {
  await pending?.prompt();
  dismissInstall();
}

export const useInstallDismissed = () =>
  useSyncExternalStore(
    subscribe,
    () => dismissed,
    () => true,
  );

export const useCanPromptInstall = () =>
  useSyncExternalStore(
    subscribe,
    () => pending !== null,
    () => false,
  );

export const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  ("standalone" in navigator && navigator.standalone === true);

const IN_APP_BROWSER = /; wv\)|FBAN|FBAV|Instagram|Line\//;

export function installSteps(userAgent: string, touchPoints: number): string | null {
  if (IN_APP_BROWSER.test(userAgent)) return null;
  const ipad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (ipad || /iPhone|iPod/.test(userAgent)) {
    if (/CriOS|FxiOS|EdgiOS/.test(userAgent)) {
      return "Open the browser's share menu, then choose Add to Home Screen.";
    }
    const version = Number(/Version\/(\d+)/.exec(userAgent)?.[1] ?? 0);
    if (!ipad && version >= 26) {
      return "Tap the three dots next to the address bar, then Share, then Add to Home Screen.";
    }
    return "Tap the Share button, then choose Add to Home Screen.";
  }
  if (!/Android/.test(userAgent)) return null;
  if (/SamsungBrowser/.test(userAgent)) {
    return "Open the browser menu, choose Add page to, then Home screen.";
  }
  if (/Firefox/.test(userAgent)) return "Open the browser menu, then choose Add to Home screen.";
  return "Open the browser menu, then choose Add to Home screen or Install app.";
}
