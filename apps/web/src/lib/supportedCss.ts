// The parts of the public pages that custom CSS can rely on. The settings page lists these, and
// supportedCss.test.ts fails if one disappears. Everything else, such as Tailwind utility classes,
// can change in any release. Keep the Custom CSS section of the docs in step with these lists.

export const SUPPORTED_CLASSES = [
  { name: "uc-public", wraps: "The whole public page" },
  { name: "uc-header", wraps: "The header" },
  { name: "uc-main", wraps: "The page content between the header and footer" },
  { name: "uc-footer", wraps: "The footer" },
  { name: "uc-embed", wraps: "An embed" },
] as const;

export const SUPPORTED_VARIABLES = [
  { name: "--bg", colour: "The page background" },
  { name: "--surface", colour: "Cards, panels, and focused inputs" },
  { name: "--hover", colour: "Hover backgrounds, inputs, and chips" },
  { name: "--raised", colour: "Menus and dropdowns" },
  { name: "--line", colour: "Borders and dividers" },
  { name: "--fg", colour: "Text" },
  { name: "--muted", colour: "Secondary text" },
  { name: "--faint", colour: "Hints, placeholders, and counts" },
  { name: "--accent", colour: "The accent colour, as on the main buttons" },
  { name: "--accent-soft", colour: "Soft accent backgrounds, such as selected items" },
  { name: "--accent-text", colour: "Accent text, such as links" },
] as const;

// Set on the html element in dark mode, so [data-theme="dark"] scopes styles to dark mode.
export const DARK_THEME_SELECTOR = '[data-theme="dark"]';
