import { useEffect } from "react";
import { useLocation } from "wouter";
import { useConsent } from "../lib/consent";
import { useMe } from "../lib/queries";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const SCRIPT_ID = "usercue-ga";

// pages whose address holds a one-time token, plus staff and embedded pages, are never measured
const UNTRACKED = /^\/(?:admin|embed|join|reset-password|unsubscribe)(?:\/|$)/;

function disable(id: string, value: boolean) {
  (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = value;
}

function clearCookies() {
  const parts = window.location.hostname.split(".");
  const suffixes = parts.map((_, index) => parts.slice(index).join("."));
  const domains = [
    "",
    ...suffixes.flatMap((suffix) => [`; domain=${suffix}`, `; domain=.${suffix}`]),
  ];
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (!name?.startsWith("_ga")) continue;
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
    }
  }
}

function load(id: string) {
  disable(id, false);
  if (document.getElementById(SCRIPT_ID)) return;
  window.dataLayer = window.dataLayer ?? [];
  window.gtag = function gtag(..._args: unknown[]) {
    window.dataLayer?.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: false });
  const script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
}

export function Analytics() {
  const { data: me } = useMe();
  const consent = useConsent();
  const [location] = useLocation();
  const id = me?.analyticsId ?? null;
  const staff = Boolean(me?.user?.staff);
  const granted = Boolean(id) && consent === "granted" && !staff;
  const tracked = granted && !UNTRACKED.test(location);

  useEffect(() => {
    if (!id) return;
    if (tracked) {
      load(id);
      return;
    }
    disable(id, true);
    if (!granted) clearCookies();
  }, [id, granted, tracked]);

  useEffect(() => {
    if (!tracked) return;
    window.gtag?.("event", "page_view", {
      page_path: location,
      page_location: window.location.href,
      page_title: document.title,
    });
  }, [tracked, location]);

  return null;
}
