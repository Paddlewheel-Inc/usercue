import { findUrls } from "@usercue/shared";

export interface LinkHint {
  url: string;
  node: Text;
  start: number;
  end: number;
}

export function bareUrl(text: string): string | null {
  const value = text.trim();
  if (!value || /\s/.test(value)) return null;
  const found = findUrls(value);
  const first = found[0];
  return found.length === 1 && first && first.start === 0 ? first.url : null;
}

function insideLink(node: Node): boolean {
  return Boolean(node.parentElement?.closest("a"));
}

function caret(root: HTMLElement | null): { node: Text; offset: number } | null {
  const sel = window.getSelection();
  if (!root || !sel?.rangeCount || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return null;
  const node = range.startContainer as Text;
  if (!root.contains(node) || insideLink(node)) return null;
  return { node, offset: range.startOffset };
}

export function hintBeforeCaret(root: HTMLElement | null): LinkHint | null {
  const at = caret(root);
  if (!at) return null;
  const match = /(?:^|[\s ])(\S+)[\s ]$/.exec(at.node.data.slice(0, at.offset));
  const word = match?.[1];
  if (!match || !word) return null;
  const url = bareUrl(word);
  if (!url) return null;
  const start = at.offset - word.length - 1;
  return { url, node: at.node, start, end: start + url.length };
}

export function hintAtCaret(
  root: HTMLElement | null,
  inserted: string,
  url: string,
): LinkHint | null {
  const at = caret(root);
  if (!at) return null;
  const start = at.offset - inserted.length;
  if (start < 0 || at.node.data.slice(start, at.offset) !== inserted) return null;
  return { url, node: at.node, start, end: start + url.length };
}

export function hintValid(hint: LinkHint): boolean {
  return (
    hint.node.isConnected &&
    hint.node.data.slice(hint.start, hint.end) === hint.url &&
    !insideLink(hint.node)
  );
}
