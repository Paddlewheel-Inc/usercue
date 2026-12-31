import { CHANGELOG_SECTIONS, type ChangelogSection, stripHtml } from "@usercue/shared";

export function readSection(value: string | null): ChangelogSection | undefined {
  return CHANGELOG_SECTIONS.find((section) => section.toLowerCase() === value);
}

export function matchesUpdate(
  entry: { title: string; body: string },
  search: string,
  section?: ChangelogSection,
): boolean {
  if (section && !entry.body.includes(`data-section="${section}"`)) return false;
  const query = search.trim().toLowerCase();
  return !query || stripHtml(`${entry.title} ${entry.body}`).toLowerCase().includes(query);
}
