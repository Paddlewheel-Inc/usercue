import {
  CHANGELOG_SECTIONS,
  type ChangelogSection,
  changelogSectionChip,
  changelogSectionLabel,
  escapeHtml,
  IMAGE_WIDTH,
  INLINE_RULES,
  isEmptyHtml,
  LIMITS,
  MARKDOWN_HINT,
  markdownToHtml,
  mentionChip,
  roleMentionChip,
  sanitizeHtml,
} from "@usercue/shared";
import {
  type PointerEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { uploadFile } from "../lib/api";
import { type EmojiMatch, emojiFor, loadEmoji, searchEmoji } from "../lib/emoji";
import { longDate } from "../lib/format";
import { bareUrl, hintAtCaret, hintBeforeCaret, hintValid, type LinkHint } from "../lib/linkPrompt";
import { useChangelog, useMe, usePeople, usePosts } from "../lib/queries";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import {
  At,
  Bold,
  BulletList,
  Close,
  CodeBlock,
  CodeIcon,
  Hash,
  Heading,
  Highlight,
  History,
  ImageIcon,
  Italic,
  LinkIcon,
  NumberedList,
  QuoteIcon,
  Strikethrough,
  TextSize,
  Underline,
} from "./icons";
import { enhanceVideos, plainVideoHtml } from "./player";
import { Avatar, RoleBadge } from "./ui";
import { StatusIcon } from "./WorkflowIcon";

interface EditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  maxLength?: number;
  mentions?: boolean;
  people?: boolean;
  headings?: boolean;
  sections?: boolean;
  excludeId?: number;
  autoFocus?: boolean;
}

interface EmojiMenu {
  items: EmojiMatch[];
  index: number;
  top: number;
  left: number;
}

interface ImageFrame {
  top: number;
  left: number;
  width: number;
  height: number;
}

function exec(command: string, value?: string) {
  document.execCommand(command, false, value);
}

const STATES = [
  "bold",
  "italic",
  "underline",
  "strikeThrough",
  "insertUnorderedList",
  "insertOrderedList",
];

const HIGHLIGHT = 'mark, [style*="background"]';
const HIGHLIGHT_COLOR = "rgb(255, 228, 240)";

function readFormats(root: HTMLElement | null) {
  const sel = window.getSelection();
  const { anchorNode, focusNode } = sel ?? {};
  if (!root || !anchorNode || !focusNode) return "";
  if (!root.contains(anchorNode) || !root.contains(focusNode)) return "";
  const inside = (selector: string) =>
    [anchorNode, focusNode].every((node) => {
      const element = node instanceof Element ? node : node.parentElement;
      const match = element?.closest(selector);
      return Boolean(match && match !== root && root.contains(match));
    });
  const link = inside("a");
  const on = STATES.filter(
    (command) =>
      document.queryCommandState(command) && !(command === "underline" && link && !inside("u")),
  );
  const block = document.queryCommandValue("formatBlock");
  if (/^h[23]$/i.test(block)) on.push("heading");
  if (/^pre$/i.test(block) || inside("pre")) on.push("codeBlock");
  else if (inside("code")) on.push("code");
  if (inside("small")) on.push("subtext");
  if (inside("blockquote")) on.push("quote");
  const pending = sel?.isCollapsed && document.queryCommandValue("backColor") === HIGHLIGHT_COLOR;
  if (pending || inside(HIGHLIGHT)) on.push("highlight");
  if (link) on.push("link");
  return on.join(" ");
}

const MEDIA = "img, video, audio, iframe, svg, picture, hr";
const isEmptyRange = (range: Range) =>
  !range.toString() && !range.cloneContents().querySelector(MEDIA);

function unhighlight(element: Element, range: Range) {
  const inner = document.createRange();
  inner.selectNodeContents(element);
  if (!range.collapsed) {
    if (element.contains(range.startContainer)) {
      inner.setStart(range.startContainer, range.startOffset);
    }
    if (element.contains(range.endContainer)) inner.setEnd(range.endContainer, range.endOffset);
    if (isEmptyRange(inner)) return [];
  }
  const outside = (set: (part: Range) => void) => {
    const part = document.createRange();
    part.selectNodeContents(element);
    set(part);
    if (isEmptyRange(part)) return [];
    const copy = element.cloneNode(false) as Element;
    copy.append(part.cloneContents());
    return [copy];
  };
  const before = outside((part) => part.setEnd(inner.startContainer, inner.startOffset));
  const after = outside((part) => part.setStart(inner.endContainer, inner.endOffset));
  const plain = [...inner.cloneContents().childNodes];
  element.replaceWith(...before, ...plain, ...after);
  return plain;
}

function caretText(root: HTMLElement | null) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return null;
  const node = range.startContainer as Text;
  if (!root?.contains(node)) return null;
  const end = range.startOffset;
  return { node, end, text: node.data.slice(0, end) };
}

function readMention(root: HTMLElement | null) {
  const caret = caretText(root);
  const match = caret?.text.match(/(^|[\s\u00a0])#([^\s#]*)$/);
  if (!caret || !match) return null;
  const query = match[2] ?? "";
  return { node: caret.node, start: caret.end - query.length - 1, end: caret.end, query };
}

function readPing(root: HTMLElement | null) {
  const caret = caretText(root);
  const match = caret?.text.match(/(^|[\s\u00a0])@([^\s@]*)$/);
  if (!caret || !match) return null;
  const query = match[2] ?? "";
  return { node: caret.node, start: caret.end - query.length - 1, end: caret.end, query };
}

function readSlash(root: HTMLElement | null) {
  const caret = caretText(root);
  const match = caret?.text.match(/(^|[\s\u00a0])\/([a-zA-Z]*)$/);
  if (!caret || !match) return null;
  const query = match[2] ?? "";
  return { node: caret.node, start: caret.end - query.length - 1, end: caret.end, query };
}

function sectionMatches(query: string) {
  const q = query.trim().toLowerCase();
  return CHANGELOG_SECTIONS.filter((label) => !q || label.toLowerCase().startsWith(q));
}

function readShortcode(root: HTMLElement | null) {
  const caret = caretText(root);
  const match = caret?.text.match(/(?<![\w:]):([\w+-]+)(:?)$/);
  if (!caret || !match) return null;
  return {
    node: caret.node,
    start: caret.end - match[0].length,
    end: caret.end,
    name: match[1] ?? "",
    closed: match[2] === ":",
  };
}

const TYPED = INLINE_RULES.map((rule) => ({ ...rule, pattern: new RegExp(`(?:${rule.source})$`) }));
const TRIGGERS = new Set(["*", "_", "=", "~", ")", "`"]);
const CODE = "pre, code";

function within(root: HTMLElement | null, node: Node | null | undefined, selector: string) {
  const element = node instanceof Element ? node : node?.parentElement;
  const match = element?.closest<HTMLElement>(selector);
  return match && match !== root && root?.contains(match) ? match : null;
}

function textOf(fragment: DocumentFragment) {
  const holder = document.createElement("div");
  holder.append(fragment);
  for (const br of holder.querySelectorAll("br")) br.replaceWith("\n");
  for (const line of holder.querySelectorAll("div, p")) line.before("\n");
  return holder.textContent ?? "";
}

function placeCaret(node: Node, offset: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

const EMOJI_MENU_WIDTH = 224;
const CARET_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

const BLOCKS = new Set(["DIV", "P", "LI", "UL", "OL", "H2", "H3", "PRE", "BLOCKQUOTE"]);

function lineBefore(root: HTMLElement, node: Text, offset: number) {
  let text = node.data.slice(0, offset);
  let cur: Node = node;
  while (cur !== root) {
    for (let prev = cur.previousSibling; prev; prev = prev.previousSibling) {
      if (prev.nodeName === "BR" || BLOCKS.has(prev.nodeName)) return text;
      text = (prev.textContent ?? "") + text;
    }
    const parent = cur.parentNode;
    if (!parent || parent === root || BLOCKS.has(parent.nodeName)) return text;
    cur = parent;
  }
  return text;
}

function caretAfterLink() {
  const sel = window.getSelection();
  const at = sel?.focusNode;
  const link = (at instanceof Element ? at : at?.parentElement)?.closest("a");
  if (!sel || !link) {
    sel?.collapseToEnd();
    return;
  }
  const range = document.createRange();
  const next = link.nextSibling;
  if (next instanceof Text && /^[\s\u00a0]/.test(next.data)) range.setStart(next, 1);
  else range.setStartAfter(link);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function selectText(node: Text, start: number, end: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function Editor({
  value,
  onChange,
  placeholder = "Add more detail (optional)",
  maxLength = LIMITS.body,
  mentions = false,
  people = false,
  headings = false,
  sections = false,
  excludeId,
  autoFocus = false,
}: EditorProps) {
  const { data: me } = useMe();
  const root = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const saved = useRef<Range | null>(null);
  const formatted = useRef<Element | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState<ImageFrame | null>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState("https://");
  const [linkHint, setLinkHint] = useState<LinkHint | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mention, setMention] = useState<{ query: string; pinned?: boolean } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [ping, setPing] = useState<{ query: string; pinned?: boolean } | null>(null);
  const [slash, setSlash] = useState<{ query: string; index: number } | null>(null);
  const [emoji, setEmoji] = useState<EmojiMenu | null>(null);
  const [dropping, setDropping] = useState(false);
  const [formats, setFormats] = useState("");
  const active = new Set(formats.split(" "));
  const filled = useRef(false);
  const slashItems = slash ? sectionMatches(slash.query) : [];

  useLayoutEffect(() => {
    if (filled.current) return;
    filled.current = true;
    const el = root.current;
    if (!el || value === "") return;
    el.innerHTML = sanitizeHtml(value);
    enhanceVideos(el);
    el.classList.toggle("is-empty", isEmptyHtml(el.innerHTML));
  }, [value]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (value === "" && el.innerHTML !== "") {
      el.innerHTML = "";
      el.classList.add("is-empty");
    }
    if (value === "") setLinkHint(null);
  }, [value]);

  useEffect(() => {
    if (autoFocus) root.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const sync = () => setFormats(readFormats(root.current));
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, []);

  useEffect(() => {
    if (!ping && !mention && !updating && !slash) return;
    function onPointer(event: Event) {
      const target = event.target as Node | null;
      if (!target) return;
      if (picker.current?.contains(target)) return;
      setPing(null);
      setMention(null);
      setUpdating(false);
      setSlash(null);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [ping, mention, updating, slash]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onBeforeInput = (e: InputEvent) => {
      const target = formatted.current;
      formatted.current = null;
      const sel = window.getSelection();
      if (!target?.isConnected || e.inputType !== "insertText" || !e.data) return;
      if (!sel?.rangeCount || !sel.isCollapsed) return;
      const caret = sel.getRangeAt(0);
      if (!target.contains(caret.startContainer)) return;
      const rest = document.createRange();
      rest.setStart(caret.startContainer, caret.startOffset);
      rest.setEndAfter(target);
      if (rest.toString() !== "") return;
      e.preventDefault();
      rest.selectNode(target);
      sel.removeAllRanges();
      sel.addRange(rest);
      exec("insertHTML", target.outerHTML + escapeHtml(e.data));
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  useLayoutEffect(() => {
    const img = picked;
    const outer = box.current;
    if (!img || !outer) {
      setFrame(null);
      return;
    }
    const place = () => {
      if (!img.isConnected) {
        setPicked(null);
        return;
      }
      const from = outer.getBoundingClientRect();
      const rect = img.getBoundingClientRect();
      setFrame({
        top: rect.top - from.top,
        left: rect.left - from.left,
        width: rect.width,
        height: rect.height,
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(img);
    observer.observe(outer);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [picked]);

  function resizeImage(e: PointerEvent<HTMLButtonElement>) {
    const img = picked;
    const el = root.current;
    if (!img || !el) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = img.getBoundingClientRect().width;
    const limit = Math.min(IMAGE_WIDTH.max, el.clientWidth);
    const move = (next: globalThis.PointerEvent) => {
      const width = Math.round(
        Math.min(limit, Math.max(IMAGE_WIDTH.min, startWidth + next.clientX - startX)),
      );
      img.setAttribute("width", String(width));
      setDragWidth(width);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDragWidth(null);
      emit();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function emit() {
    const el = root.current;
    if (el) {
      const videos = [...el.querySelectorAll("video")];
      videos.forEach((video, index) => {
        if (index === 0) video.setAttribute("data-lead", "");
        else video.removeAttribute("data-lead");
      });
    }
    const html = sanitizeHtml(el ? plainVideoHtml(el) : "");
    el?.classList.toggle("is-empty", isEmptyHtml(el.innerHTML));
    if (el) enhanceVideos(el);
    setFormats(readFormats(el));
    if (html.length > maxLength) return;
    onChange(isEmptyHtml(html) ? "" : html);
  }

  function remember() {
    const sel = window.getSelection();
    saved.current = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  }

  function rememberToken(token: { node: Text; start: number; end: number }) {
    const range = document.createRange();
    range.setStart(token.node, token.start);
    range.setEnd(token.node, token.end);
    saved.current = range;
  }

  function restore() {
    const range = saved.current;
    const sel = window.getSelection();
    if (!range || !sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function run(command: string, arg?: string) {
    root.current?.focus();
    exec(command, arg);
    emit();
  }

  function removeHighlight() {
    const el = root.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount) return;
    const range = sel.getRangeAt(0).cloneRange();
    const found = [...el.querySelectorAll(HIGHLIGHT)].filter((item) => range.intersectsNode(item));
    const { collapsed } = range;

    if (collapsed) {
      const element = found.at(-1);
      if (!element) {
        exec("hiliteColor", "transparent");
        emit();
        return;
      }
      const rest = document.createRange();
      rest.selectNodeContents(element);
      rest.setStart(range.startContainer, range.startOffset);
      if (!rest.toString()) {
        formatted.current = element;
        setFormats((current) => current.replace("highlight", ""));
        return;
      }
    }

    const plain = found.flatMap((element) => unhighlight(element, range));
    const first = plain[0];
    const last = plain.at(-1);
    if (first && last) {
      const next = document.createRange();
      next.setStartBefore(first);
      next.setEndAfter(last);
      if (collapsed) next.collapse(false);
      sel.removeAllRanges();
      sel.addRange(next);
    }
    emit();
  }

  function toggleInline(tag: "code" | "small", placeholder: string) {
    const el = root.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount) return;
    el.focus();
    const range = sel.getRangeAt(0);
    if (within(el, range.commonAncestorContainer, "pre")) return;
    const current = within(el, range.commonAncestorContainer, tag);
    if (current) {
      const inner = [...current.childNodes];
      current.replaceWith(...inner);
      const first = inner[0];
      const last = inner.at(-1);
      if (first && last) {
        const next = document.createRange();
        next.setStartBefore(first);
        next.setEndAfter(last);
        sel.removeAllRanges();
        sel.addRange(next);
      }
      emit();
      return;
    }
    const text = range.toString();
    const lines = textOf(range.cloneContents()).replace(/^\n+|\n+$/g, "");
    if (tag === "code" && lines.includes("\n")) {
      exec("formatBlock", "pre");
      emit();
      return;
    }
    let html = escapeHtml(text || placeholder);
    if (tag !== "code" && text) {
      const holder = document.createElement("div");
      holder.append(range.cloneContents());
      html = holder.innerHTML;
    }
    exec("insertHTML", `<${tag}>${html}</${tag}>`);
    const at = window.getSelection()?.anchorNode;
    const previous = at?.previousSibling;
    const made =
      within(el, at, tag) ??
      (previous instanceof HTMLElement && previous.tagName === tag.toUpperCase() ? previous : null);
    if (made && text) formatted.current = made;
    else if (made?.firstChild instanceof Text) {
      selectText(made.firstChild, 0, made.firstChild.length);
    }
    emit();
  }

  function toggleCodeBlock() {
    root.current?.focus();
    const current = document.queryCommandValue("formatBlock").toLowerCase();
    exec("formatBlock", current === "pre" ? "div" : "pre");
    emit();
  }

  function leaveCodeBlock(block: HTMLElement) {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return false;
    const caret = sel.getRangeAt(0);
    const after = document.createRange();
    after.selectNodeContents(block);
    after.setStart(caret.endContainer, caret.endOffset);
    if (textOf(after.cloneContents()).trim()) return false;
    const before = document.createRange();
    before.selectNodeContents(block);
    before.setEnd(caret.startContainer, caret.startOffset);
    const typed = textOf(before.cloneContents());
    if (typed && !typed.endsWith("\n")) return false;
    const line = document.createElement("div");
    line.append(document.createElement("br"));
    const kept = typed.replace(/^\n+|\n+$/g, "");
    if (kept) {
      block.textContent = kept;
      block.after(line);
    } else {
      block.replaceWith(line);
    }
    placeCaret(line, 0);
    emit();
    return true;
  }

  function toggleQuote() {
    const el = root.current;
    el?.focus();
    const sel = window.getSelection();
    const quote = within(el, sel?.anchorNode, "blockquote");
    if (quote && sel?.rangeCount) {
      const { startContainer, startOffset, endContainer, endOffset } = sel.getRangeAt(0);
      quote.replaceWith(...quote.childNodes);
      if (startContainer.isConnected && endContainer.isConnected) {
        const range = document.createRange();
        range.setStart(startContainer, startOffset);
        range.setEnd(endContainer, endOffset);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } else if (quote) quote.replaceWith(...quote.childNodes);
    else exec("formatBlock", "blockquote");
    emit();
  }

  function leaveSubtext(small: HTMLElement) {
    const el = root.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount || !sel.isCollapsed) return false;
    let block: Node = small;
    while (block.parentNode && block.parentNode !== el) block = block.parentNode;
    if (block.parentNode !== el) return false;
    const caret = sel.getRangeAt(0);
    const after = document.createRange();
    after.selectNodeContents(block);
    after.setStart(caret.endContainer, caret.endOffset);
    if (textOf(after.cloneContents()).trim() || after.cloneContents().querySelector(MEDIA)) {
      return false;
    }
    const line = document.createElement("div");
    line.append(document.createElement("br"));
    (block as ChildNode).after(line);
    placeCaret(line, 0);
    emit();
    return true;
  }

  function leaveQuote(quote: HTMLElement) {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return false;
    const caret = sel.getRangeAt(0);
    const after = document.createRange();
    after.selectNodeContents(quote);
    after.setStart(caret.endContainer, caret.endOffset);
    if (textOf(after.cloneContents()).trim() || after.cloneContents().querySelector(MEDIA)) {
      return false;
    }
    const before = document.createRange();
    before.selectNodeContents(quote);
    before.setEnd(caret.startContainer, caret.startOffset);
    const typed = textOf(before.cloneContents());
    if (typed && !typed.endsWith("\n")) return false;
    const blank = (node: ChildNode) =>
      node.nodeName === "BR" ||
      (node instanceof Text && !node.data.trim()) ||
      (node instanceof HTMLElement &&
        /^(DIV|P)$/.test(node.nodeName) &&
        !node.textContent?.trim() &&
        !node.querySelector(MEDIA));
    for (let last = quote.lastChild; last && blank(last); last = quote.lastChild) last.remove();
    const line = document.createElement("div");
    line.append(document.createElement("br"));
    if (quote.textContent?.trim() || quote.querySelector(MEDIA)) quote.after(line);
    else quote.replaceWith(line);
    placeCaret(line, 0);
    emit();
    return true;
  }

  function pastePlain(text: string) {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text.replace(/\r\n?/g, "\n"));
    range.insertNode(node);
    placeCaret(node, node.length);
    emit();
  }

  function typeMarkdown(input: InputEvent) {
    const el = root.current;
    const sel = window.getSelection();
    if (!el || input.isComposing || input.inputType !== "insertText" || !input.data) return;
    if (!sel?.rangeCount || !sel.isCollapsed) return;
    const { startContainer, startOffset: end } = sel.getRangeAt(0);
    if (startContainer.nodeType !== Node.TEXT_NODE || !el.contains(startContainer)) return;
    if (within(el, startContainer, CODE)) return;
    const node = startContainer as Text;

    if (input.data === " ") {
      const line = lineBefore(el, node, end).replace(/\u00a0/g, " ");
      if (line.length > end) return;
      let command: [string, string?] | null = null;
      if (/^[-*+] $/.test(line)) command = ["insertUnorderedList"];
      else if (/^\d+[.)] $/.test(line)) command = ["insertOrderedList"];
      else if (/^```\w* $/.test(line)) command = ["formatBlock", "pre"];
      else if (line === "> ") command = ["formatBlock", "blockquote"];
      else if (headings && /^#{1,3} $/.test(line)) {
        command = ["formatBlock", line.length === 4 ? "h3" : "h2"];
      }
      if (line === "-# ") {
        selectText(node, end - line.length, end);
        exec("delete");
        toggleInline("small", "Subtext");
        return;
      }
      if (!command) return;
      if (command[0] !== "formatBlock" && document.queryCommandState(command[0])) return;
      selectText(node, end - line.length, end);
      exec("delete");
      exec(...command);
      return;
    }

    if (!TRIGGERS.has(input.data)) return;
    const before = node.data.slice(0, end);
    for (const rule of TYPED) {
      const match = rule.pattern.exec(before);
      if (!match) continue;
      const html = rule.render(match.map((part) => part && escapeHtml(part)) as RegExpMatchArray);
      if (!html) continue;
      selectText(node, end - match[0].length, end);
      exec("insertHTML", html);
      const tag = /^<(b|i|u|s|mark|a|code)[\s>]/.exec(html)?.[1];
      const at = window.getSelection()?.anchorNode?.parentElement;
      formatted.current = (tag && at?.closest(tag)) || null;
      return;
    }
  }

  function typeEmoji(input: InputEvent) {
    const outer = box.current;
    const found = input.isComposing ? null : readShortcode(root.current);
    if (!outer || !found) {
      setEmoji(null);
      return;
    }
    if (found.closed) {
      setEmoji(null);
      const char = input.data === ":" && emojiFor(found.name);
      if (!char) return;
      selectText(found.node, found.start, found.end);
      exec("insertText", char);
      return;
    }
    const items = found.name.length >= 2 ? searchEmoji(found.name) : [];
    const caret = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    if (!items.length || !caret) {
      setEmoji(null);
      return;
    }
    const from = outer.getBoundingClientRect();
    setEmoji({
      items,
      index: 0,
      top: caret.bottom - from.top + 6,
      left: Math.max(0, Math.min(caret.left - from.left, from.width - EMOJI_MENU_WIDTH)),
    });
  }

  function pickEmoji(item: EmojiMatch) {
    const found = readShortcode(root.current);
    setEmoji(null);
    if (!found) return;
    selectText(found.node, found.start, found.end);
    exec("insertText", item.emoji);
    emit();
  }

  function submitForm() {
    const form = root.current?.closest("form");
    const button = form?.querySelector<HTMLButtonElement>("button[type=submit]");
    if (form && button && !button.disabled) form.requestSubmit(button);
  }

  function applyLink() {
    restore();
    root.current?.focus();
    const url = href.trim();
    if (url && url !== "https://") exec("createLink", url);
    setLinking(false);
    setHref("https://");
    emit();
  }

  function applyLinkHint() {
    const hint = linkHint;
    setLinkHint(null);
    if (!hint || !hintValid(hint)) return;
    root.current?.focus();
    selectText(hint.node, hint.start, hint.end);
    exec("createLink", hint.url);
    caretAfterLink();
    emit();
  }

  function replaceToken(found: { node: Text; start: number; end: number } | null, html: string) {
    root.current?.focus();
    if (found?.node.isConnected) {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.setStart(found.node, found.start);
        range.setEnd(found.node, found.end);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } else {
      restore();
    }
    exec("insertHTML", html);
  }

  function insertPostRef(id: number, title: string) {
    replaceToken(readMention(root.current), `<a href="/post/${id}">${escapeHtml(title)}</a>\u00a0`);
    setMention(null);
    setPing(null);
    setSlash(null);
    emit();
  }

  function insertUpdateRef(id: number, title: string) {
    replaceToken(null, `<a href="/changelog/${id}">${escapeHtml(title)}</a>\u00a0`);
    setUpdating(false);
    emit();
  }

  function insertPerson(id: number, name: string) {
    replaceToken(readPing(root.current), `${mentionChip(id, name)}\u00a0`);
    setPing(null);
    setMention(null);
    setSlash(null);
    emit();
  }

  function insertRole(id: number, name: string) {
    replaceToken(readPing(root.current), `${roleMentionChip(id, name)}\u00a0`);
    setPing(null);
    setMention(null);
    setSlash(null);
    emit();
  }

  function insertSection(label: ChangelogSection) {
    replaceToken(readSlash(root.current), `${changelogSectionChip(label)}\u00a0`);
    setSlash(null);
    setMention(null);
    setPing(null);
    emit();
  }

  async function insertFile(next: File, keepCaret = false) {
    const video = isVideo(next);
    setError(null);
    const max = me?.uploadLimits.videoBytes;
    if (video && max && next.size > max) {
      setError(`Video is too large (max ${max / 1_000_000} MB)`);
      return;
    }
    setBusy(true);
    try {
      const url = await uploadFile(next);
      root.current?.focus();
      if (!keepCaret) restore();
      if (video) {
        const lead = !root.current?.querySelector("video");
        exec(
          "insertHTML",
          `<video src="${url}" playsinline preload="metadata" contenteditable="false"${lead ? ' data-lead=""' : ""}></video>`,
        );
      } else {
        exec("insertImage", url);
      }
      emit();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload that file");
    } finally {
      setBusy(false);
    }
  }

  async function insertFiles(files: File[]) {
    remember();
    for (let i = 0; i < files.length; i++) {
      const next = files[i];
      if (next) await insertFile(next, i > 0);
    }
  }

  function dropFiles(event: ReactDragEvent) {
    const files = [...event.dataTransfer.files].filter(isMedia);
    dragDepth.current = 0;
    setDropping(false);
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (files.length === 0) {
      setError("Use a JPEG, PNG, GIF, MP4, WebM, or MOV");
      return;
    }
    void insertFiles(files);
  }

  return (
    <div
      ref={box}
      className="relative flex flex-col gap-2"
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDropping(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDropping(false);
      }}
      onDrop={dropFiles}
    >
      <div className="flex flex-wrap items-center gap-0.5">
        {headings && (
          <Tool
            label="Heading"
            active={active.has("heading")}
            onClick={() => {
              root.current?.focus();
              const current = document.queryCommandValue("formatBlock").toLowerCase();
              exec("formatBlock", current === "h2" ? "div" : "h2");
              emit();
            }}
          >
            <Heading />
          </Tool>
        )}
        <Tool label="Bold" keys="⌘B" active={active.has("bold")} onClick={() => run("bold")}>
          <Bold />
        </Tool>
        <Tool label="Italic" keys="⌘I" active={active.has("italic")} onClick={() => run("italic")}>
          <Italic />
        </Tool>
        <Tool
          label="Underline"
          keys="⌘U"
          active={active.has("underline")}
          onClick={() => run("underline")}
        >
          <Underline />
        </Tool>
        <Tool
          label="Strikethrough"
          keys="⌘⇧X"
          active={active.has("strikeThrough")}
          onClick={() => run("strikeThrough")}
        >
          <Strikethrough />
        </Tool>
        <Tool
          label="Highlight"
          active={active.has("highlight")}
          onClick={() => {
            exec("styleWithCSS", "true");
            root.current?.focus();
            if (active.has("highlight")) {
              removeHighlight();
              return;
            }
            formatted.current = null;
            exec("hiliteColor", "#ffe4f0");
            exec("backColor", "#ffe4f0");
            emit();
          }}
        >
          <Highlight />
        </Tool>
        <Tool
          label="Code"
          keys="⌘E"
          active={active.has("code")}
          onClick={() => toggleInline("code", "code")}
        >
          <CodeIcon />
        </Tool>
        <Tool
          label="Subtext"
          active={active.has("subtext")}
          onClick={() => toggleInline("small", "Subtext")}
        >
          <TextSize />
        </Tool>
        <Tool
          label="Bulleted list"
          keys="⌘⇧8"
          active={active.has("insertUnorderedList")}
          onClick={() => run("insertUnorderedList")}
        >
          <BulletList />
        </Tool>
        <Tool
          label="Numbered list"
          keys="⌘⇧7"
          active={active.has("insertOrderedList")}
          onClick={() => run("insertOrderedList")}
        >
          <NumberedList />
        </Tool>
        <Tool label="Quote" active={active.has("quote")} onClick={toggleQuote}>
          <QuoteIcon />
        </Tool>
        <Tool label="Code block" active={active.has("codeBlock")} onClick={toggleCodeBlock}>
          <CodeBlock />
        </Tool>
        <Tool
          label="Link"
          keys="⌘K"
          active={linking || active.has("link")}
          onClick={() => {
            remember();
            setMention(null);
            setUpdating(false);
            setLinking((open) => !open);
          }}
        >
          <LinkIcon />
        </Tool>
        {mentions && (
          <Tool
            label="Reference a suggestion"
            active={Boolean(mention?.pinned)}
            onClick={() => {
              remember();
              setLinking(false);
              setPing(null);
              setUpdating(false);
              setMention({ query: "", pinned: true });
            }}
          >
            <Hash />
          </Tool>
        )}
        {mentions && me?.changelogEnabled && (
          <Tool
            label="Reference an update"
            active={updating}
            onClick={() => {
              remember();
              setLinking(false);
              setPing(null);
              setMention(null);
              setUpdating(true);
            }}
          >
            <History />
          </Tool>
        )}
        {people && (
          <Tool
            label="Mention someone"
            active={Boolean(ping?.pinned)}
            onClick={() => {
              remember();
              setLinking(false);
              setMention(null);
              setUpdating(false);
              setPing({ query: "", pinned: true });
            }}
          >
            <At />
          </Tool>
        )}
        <Tool label="Image or video" onClick={() => file.current?.click()} disabled={busy}>
          <ImageIcon />
        </Tool>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/gif,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
          multiple
          className="hidden"
          onChange={(e) => {
            const next = [...(e.target.files ?? [])];
            e.target.value = "";
            if (next.length) void insertFiles(next);
          }}
        />
      </div>

      {linking && (
        <div className="flex items-center gap-2">
          <input
            className="input"
            placeholder="https://"
            value={href}
            autoFocus
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
              if (e.key === "Escape") setLinking(false);
            }}
          />
          <button type="button" className="btn-quiet" onClick={applyLink}>
            Add
          </button>
        </div>
      )}

      {linkHint && (
        <div
          role="status"
          className="flex animate-rise items-center gap-2 rounded-xl bg-hover/70 py-1 pr-1 pl-3 text-[12px]"
        >
          <LinkIcon className="shrink-0 text-faint" />
          <span className="min-w-0 flex-1 truncate text-muted">
            Turn <span className="text-fg">{linkHint.url}</span> into a link?
          </span>
          <button
            type="button"
            className="btn-quiet h-7 shrink-0 px-2.5"
            onMouseDown={(e) => e.preventDefault()}
            onClick={applyLinkHint}
          >
            Make link
          </button>
          <button
            type="button"
            aria-label="Keep as text"
            title="Keep as text"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setLinkHint(null)}
          >
            <Close width={12} height={12} />
          </button>
        </div>
      )}

      {(mention || updating || ping || (slash && slashItems.length > 0)) && (
        <div ref={picker}>
          {mention && (
            <SuggestionPicker
              query={mention.query}
              excludeId={excludeId}
              focusSearch={Boolean(mention.pinned)}
              onPick={insertPostRef}
              onClose={() => setMention(null)}
            />
          )}

          {updating && <UpdatePicker onPick={insertUpdateRef} onClose={() => setUpdating(false)} />}

          {ping && (
            <PeoplePicker
              query={ping.query}
              focusSearch={Boolean(ping.pinned)}
              onPick={insertPerson}
              onPickRole={insertRole}
              onClose={() => setPing(null)}
            />
          )}

          {slash && slashItems.length > 0 && (
            <div role="listbox" aria-label="Section" className="menu w-44 py-1">
              {slashItems.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  role="option"
                  aria-selected={i === slash.index}
                  className={`menu-item gap-2 ${i === slash.index ? "bg-hover text-fg" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertSection(label)}
                >
                  <span className={`changelog-chip ${sectionToneClass(label)}`}>{label}</span>
                  <span className="text-faint">/{label.toLowerCase()}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={root}
        role="textbox"
        aria-multiline="true"
        aria-placeholder={placeholder}
        contentEditable
        data-placeholder={placeholder}
        className={`rich editor is-empty min-h-16 outline-none ${dropping ? "is-dropping" : ""}`}
        onInput={(e) => {
          const input = e.nativeEvent as InputEvent;
          const typedSpace = input.inputType === "insertText" && input.data === " ";
          const typedHint = typedSpace ? hintBeforeCaret(root.current) : null;
          typeMarkdown(input);
          typeEmoji(input);
          if (typedHint) setLinkHint(typedHint);
          else setLinkHint((hint) => (hint && hintValid(hint) ? hint : null));
          if (mentions) {
            const found = readMention(root.current);
            if (found) {
              rememberToken(found);
              setMention({ query: found.query });
              setPing(null);
            } else {
              setMention((open) => (open?.pinned ? open : null));
            }
          }
          if (people) {
            const found = readPing(root.current);
            if (found) {
              rememberToken(found);
              setPing({ query: found.query });
              setMention(null);
            } else {
              setPing((open) => (open?.pinned ? open : null));
            }
          }
          if (sections) {
            const found = readSlash(root.current);
            if (found) {
              rememberToken(found);
              setSlash({ query: found.query, index: 0 });
            } else {
              setSlash(null);
            }
          }
          emit();
        }}
        onPaste={(e) => {
          const media = [...e.clipboardData.files].find(
            (item) => item.type.startsWith("image/") || isVideo(item),
          );
          if (media) {
            e.preventDefault();
            remember();
            void insertFile(media);
            return;
          }
          const text = e.clipboardData.getData("text/plain");
          if (within(root.current, window.getSelection()?.anchorNode, CODE)) {
            e.preventDefault();
            pastePlain(text);
            return;
          }
          const pastedUrl = bareUrl(text);
          if (pastedUrl && !window.getSelection()?.anchorNode?.parentElement?.closest("a")) {
            e.preventDefault();
            exec("insertText", text.trim());
            setLinkHint(hintAtCaret(root.current, text.trim(), pastedUrl));
            emit();
            return;
          }
          if (!MARKDOWN_HINT.test(text)) return;
          e.preventDefault();
          exec("insertHTML", markdownToHtml(text, { headings }));
          emit();
        }}
        onFocus={() => void loadEmoji()}
        onClick={(e) => {
          setEmoji(null);
          const target = e.target;
          if (!(target instanceof HTMLImageElement)) {
            setPicked(null);
            return;
          }
          const range = document.createRange();
          range.selectNode(target);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
          setPicked(target);
        }}
        onBlur={() => {
          setPicked(null);
          setEmoji(null);
        }}
        onKeyDown={(e) => {
          setPicked(null);
          const mod = e.metaKey || e.ctrlKey;
          if (emoji && !mod && !e.nativeEvent.isComposing) {
            const count = emoji.items.length;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : count - 1;
              setEmoji({ ...emoji, index: (emoji.index + step) % count });
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              const item = emoji.items[emoji.index];
              if (item) pickEmoji(item);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setEmoji(null);
              return;
            }
            if (CARET_KEYS.has(e.key)) setEmoji(null);
          }
          if (slash && slashItems.length > 0 && !mod && !e.nativeEvent.isComposing) {
            const count = slashItems.length;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : count - 1;
              setSlash({ ...slash, index: (slash.index + step) % count });
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              const item = slashItems[slash.index];
              if (item) insertSection(item);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setSlash(null);
              return;
            }
          }
          if (e.key === "Escape" && linkHint) {
            e.preventDefault();
            setLinkHint(null);
            return;
          }
          if (e.key === "Escape" && mention) {
            e.preventDefault();
            setMention(null);
            return;
          }
          if (e.key === "Escape" && ping) {
            e.preventDefault();
            setPing(null);
            return;
          }
          if (e.key === "Enter" && !mod && !e.shiftKey && !e.nativeEvent.isComposing) {
            const at = window.getSelection()?.anchorNode;
            const block = within(root.current, at, "pre");
            const quote = block ? null : within(root.current, at, "blockquote");
            const small = block || quote ? null : within(root.current, at, "small");
            if (block && leaveCodeBlock(block)) e.preventDefault();
            else if (quote && leaveQuote(quote)) e.preventDefault();
            else if (small && leaveSubtext(small)) e.preventDefault();
            return;
          }
          if (!mod) return;
          if (e.key === "Enter") {
            e.preventDefault();
            submitForm();
            return;
          }
          const key = e.key.toLowerCase();
          if (e.shiftKey && (e.code === "Digit8" || e.code === "Digit7")) {
            e.preventDefault();
            run(e.code === "Digit8" ? "insertUnorderedList" : "insertOrderedList");
          } else if (e.shiftKey && key === "x") {
            e.preventDefault();
            run("strikeThrough");
          } else if (key === "b") {
            e.preventDefault();
            run("bold");
          } else if (key === "i") {
            e.preventDefault();
            run("italic");
          } else if (key === "u") {
            e.preventDefault();
            run("underline");
          } else if (key === "e") {
            e.preventDefault();
            toggleInline("code", "code");
          } else if (key === "k") {
            e.preventDefault();
            remember();
            setLinking(true);
          }
        }}
      />
      {picked && frame && (
        <div className="pointer-events-none absolute rounded-xl ring-2 ring-accent" style={frame}>
          <button
            type="button"
            aria-label="Resize image"
            title="Drag to resize, double-click to reset"
            className="pointer-events-auto absolute top-1/2 -right-1.5 h-8 w-3 -translate-y-1/2 cursor-ew-resize touch-none rounded-full border-2 border-accent bg-surface shadow-sm"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={resizeImage}
            onDoubleClick={() => {
              picked.removeAttribute("width");
              emit();
            }}
          />
          {dragWidth !== null && (
            <span className="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] text-white tabular-nums">
              {dragWidth} px
            </span>
          )}
        </div>
      )}
      {emoji && (
        <div
          role="listbox"
          aria-label="Emoji"
          className="menu absolute z-30 py-1"
          style={{ top: emoji.top, left: emoji.left, width: EMOJI_MENU_WIDTH }}
        >
          {emoji.items.map((item, i) => (
            <button
              key={item.name}
              type="button"
              role="option"
              aria-selected={i === emoji.index}
              className={`menu-item ${i === emoji.index ? "bg-hover text-fg" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickEmoji(item)}
            >
              <span className="text-base leading-none">{item.emoji}</span>
              <span className="truncate">:{item.name}:</span>
            </button>
          ))}
        </div>
      )}
      {dropping && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-surface/90 ring-1 ring-fg">
          <p className="text-[13px] font-medium">Drop an image or video</p>
        </div>
      )}
      {error && <p className="text-xs text-rose-500">{error}</p>}
    </div>
  );
}

function isImage(file: File) {
  return file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/gif";
}

export function isMedia(file: File) {
  return isImage(file) || isVideo(file);
}

function isVideo(file: File) {
  if (file.type === "video/mp4" || file.type === "video/webm" || file.type === "video/quicktime") {
    return true;
  }
  if (file.type !== "" && file.type !== "application/octet-stream") return false;
  return /\.(mp4|webm|mov)$/i.test(file.name);
}

function sectionToneClass(label: string) {
  switch (changelogSectionLabel(label)) {
    case "New":
      return "is-new";
    case "Changed":
      return "is-changed";
    case "Fixed":
      return "is-fixed";
    case "Removed":
      return "is-removed";
    default:
      return "";
  }
}

export function PeoplePicker({
  query,
  focusSearch = false,
  onPick,
  onPickRole,
  onClose,
}: {
  query: string;
  focusSearch?: boolean;
  onPick: (id: number, name: string) => void;
  onPickRole: (id: number, name: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(query);
  useEffect(() => setQ(query), [query]);
  const { data } = usePeople(q.trim());
  const list = data?.people ?? [];
  const roles = data?.roles ?? [];

  return (
    <div className="card overflow-hidden p-1.5">
      <input
        className="input h-8"
        placeholder={roles.length > 0 ? "Search people and roles…" : "Search people…"}
        value={q}
        autoFocus={focusSearch}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const first = list[0];
            const firstRole = roles[0];
            if (first) onPick(first.id, first.name);
            else if (firstRole) onPickRole(firstRole.id, firstRole.name);
          }
        }}
      />
      <ul className="mt-1 max-h-56 overflow-y-auto">
        {list.length === 0 && roles.length === 0 && (
          <li className="px-2.5 py-2 text-[12px] text-faint">No matching people</li>
        )}
        {roles.length > 0 && (
          <li className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">
            Roles
          </li>
        )}
        {roles.map((role) => (
          <li key={`role-${role.id}`}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-hover"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPickRole(role.id, role.name)}
            >
              {role.iconUrl ? (
                <RoleBadge name={role.name} iconUrl={role.iconUrl} size="sm" />
              ) : (
                <span className="inline-flex size-4 items-center justify-center rounded-md bg-accent-soft text-[10px] font-semibold text-accent-text">
                  @
                </span>
              )}
              <span className="min-w-0 truncate text-[13px]">{role.name}</span>
            </button>
          </li>
        ))}
        {roles.length > 0 && list.length > 0 && (
          <li className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">
            People
          </li>
        )}
        {list.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-hover"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(person.id, person.name)}
            >
              <Avatar name={person.name} src={person.avatarUrl} size="xs" />
              <span className="min-w-0 truncate text-[13px]">{person.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SuggestionPicker({
  query,
  excludeId,
  excludeIds,
  focusSearch = false,
  onPick,
  onClose,
}: {
  query: string;
  excludeId?: number;
  excludeIds?: readonly number[];
  focusSearch?: boolean;
  onPick: (id: number, title: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(query);
  useEffect(() => setQ(query), [query]);
  const search = useDebouncedValue(q.trim(), 250);
  const excluded = (excludeId === undefined ? 0 : 1) + (excludeIds?.length ?? 0);
  const { data: posts } = usePosts({
    q: search || undefined,
    sort: "top",
    limit: String(Math.min(100, 7 + excluded)),
  });
  const list = (posts ?? [])
    .filter((post) => post.id !== excludeId && !excludeIds?.includes(post.id))
    .slice(0, 7);

  return (
    <div className="card overflow-hidden p-1.5">
      <input
        className="input h-8"
        placeholder="Search suggestions…"
        value={q}
        autoFocus={focusSearch}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const first = list[0];
            if (first) onPick(first.id, first.title);
          }
        }}
      />
      <ul className="mt-1 max-h-56 overflow-y-auto">
        {list.length === 0 && (
          <li className="px-2.5 py-2 text-[12px] text-faint">No matching suggestions</li>
        )}
        {list.map((post) => (
          <li key={post.id}>
            <button
              type="button"
              className="flex w-full items-start gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-hover"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(post.id, post.title)}
            >
              <span className="mt-1">
                <StatusIcon status={post.status} size={12} labelled />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{post.title}</span>
                <span className="block truncate text-[11px] text-faint">{post.authorName}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UpdatePicker({
  onPick,
  onClose,
}: {
  onPick: (id: number, title: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const { data: me } = useMe();
  const { data, isLoading } = useChangelog(true, Boolean(me?.user?.staff));
  const search = q.trim().toLowerCase();
  const list = (data?.entries ?? [])
    .filter(
      (entry) =>
        entry.publicationStatus === "published" && entry.title.toLowerCase().includes(search),
    )
    .slice(0, 7);

  return (
    <div className="card overflow-hidden p-1.5">
      <input
        className="input h-8"
        placeholder="Search updates…"
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            const first = list[0];
            if (first) onPick(first.id, first.title);
          }
        }}
      />
      <ul className="mt-1 max-h-56 overflow-y-auto">
        {list.length === 0 && (
          <li className="px-2.5 py-2 text-[12px] text-faint">
            {isLoading ? "Loading updates…" : "No matching updates"}
          </li>
        )}
        {list.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="flex w-full items-start gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-hover"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(entry.id, entry.title)}
            >
              <span className="mt-1 text-faint">
                <History width={12} height={12} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{entry.title}</span>
                {entry.publishedAt !== null && (
                  <span className="block truncate text-[11px] text-faint">
                    {longDate(entry.publishedAt)}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tool({
  label,
  keys,
  active,
  onClick,
  disabled,
  children,
}: {
  label: string;
  keys?: string;
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={keys ? `${label} (${keys})` : label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex size-7 items-center justify-center rounded-lg transition-colors disabled:opacity-40 ${
        active ? "bg-accent-soft text-accent-text" : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}
