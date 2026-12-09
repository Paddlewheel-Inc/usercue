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

export const DARK_THEME_SELECTOR = '[data-theme="dark"]';
