import { pageTitle, type TitlePart } from "@usercue/shared";
import { useEffect } from "react";
import { useMe, useNotifications } from "./queries";

export function usePageTitle(parts: readonly TitlePart[] | null) {
  const { data: me } = useMe();
  const { data: notices } = useNotifications(false);
  const unread = me?.user ? (notices?.unread ?? 0) : 0;
  const title = parts && me ? pageTitle(parts, me.siteName ?? "", unread) : null;
  useEffect(() => {
    if (title !== null && typeof document !== "undefined") document.title = title;
  }, [title]);
}

export function PageTitle({ parts }: { parts: readonly TitlePart[] | null }) {
  usePageTitle(parts);
  return null;
}
