import type { ReactNode } from "react";
import { Link } from "wouter";
import { useMe } from "../lib/queries";
import { canOpenSettingsPage, settingsTextParts } from "../lib/settingsPages";

export function SettingsText({
  text,
  linkClassName = "font-medium text-accent-text",
}: {
  text: string;
  linkClassName?: string;
}) {
  const { data: me } = useMe();
  const parts: ReactNode[] = [];
  for (const [index, part] of settingsTextParts(text, (id) =>
    canOpenSettingsPage(me, id),
  ).entries()) {
    parts.push(
      typeof part === "string" ? (
        part
      ) : (
        <Link key={index} href={part.href} className={linkClassName}>
          here
        </Link>
      ),
    );
  }
  return <>{parts}</>;
}
