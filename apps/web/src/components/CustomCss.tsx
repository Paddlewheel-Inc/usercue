import { useEffect } from "react";
import { useLocation } from "wouter";
import { useMe } from "../lib/queries";

export function CustomCss() {
  const { data: me } = useMe();
  const [location] = useLocation();
  const version = location.startsWith("/account") ? null : me?.customCss;
  useEffect(() => {
    if (!version) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `/api/customize/custom.css?v=${encodeURIComponent(version)}`;
    document.head.append(link);
    return () => link.remove();
  }, [version]);
  return null;
}
