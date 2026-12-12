import { db } from "./db";

const UPDATES_TTL_MS = 60_000;

const readSwitches = db.query<{ maintenance_mode: number; changelog_enabled: number }>(
  "SELECT maintenance_mode, changelog_enabled FROM workspace WHERE id = 1",
);
const listPublished = db.query<{ published_at: number }>(
  `SELECT published_at FROM changelog_entries
   WHERE published_at <= EXTRACT(EPOCH FROM NOW())::bigint ORDER BY published_at DESC LIMIT 10`,
);

let cached: { published: number[]; expires: number } | undefined;
let generation = 0;

export function forgetPublishedUpdates() {
  cached = undefined;
  generation++;
}

async function loadPublishedUpdates() {
  const switches = await readSwitches.get();
  if (switches?.maintenance_mode === 1 || switches?.changelog_enabled !== 1) return [];
  return (await listPublished.all()).map((row) => Number(row.published_at));
}

export async function publishedUpdates() {
  if (cached && cached.expires > Date.now()) return cached.published;
  const started = generation;
  const published = await loadPublishedUpdates();
  if (started === generation) cached = { published, expires: Date.now() + UPDATES_TTL_MS };
  return published;
}

export const EMBED_SCRIPT = `(function () {
  var script = document.currentScript;
  if (!script || !script.src) return;
  var origin = new URL(script.src).origin;
  var data = script.dataset;
  var KINDS = ["feedback", "roadmap", "changelog"];
  var frames = [];
  var ssoToken = /^[A-Za-z0-9_.-]{1,4096}$/.test(data.ssoToken || "") ? data.ssoToken : "";

  function frameUrl(kind, board) {
    var url = origin + "/embed/" + kind;
    if (board) url += "?board=" + encodeURIComponent(board);
    return url + "#sso=" + ssoToken;
  }

  function createFrame(kind, board) {
    var frame = document.createElement("iframe");
    frame.src = frameUrl(kind, board);
    frame.title = kind.charAt(0).toUpperCase() + kind.slice(1);
    frame.loading = "lazy";
    frame.style.cssText = "border:0;width:100%;height:100%;display:block;background:transparent;color-scheme:normal";
    frames.push(frame);
    return frame;
  }

  window.addEventListener("message", function (event) {
    if (event.origin !== origin || !event.data || event.data.type !== "usercue:height") return;
    frames.forEach(function (frame) {
      if (frame.contentWindow === event.source && frame.dataset.auto === "true") {
        frame.style.height = Math.max(240, Number(event.data.height) || 0) + "px";
      }
    });
  });

  document.querySelectorAll("[data-usercue-embed]").forEach(function (target) {
    var kind = target.getAttribute("data-usercue-embed");
    if (KINDS.indexOf(kind) === -1) return;
    var frame = createFrame(kind, target.getAttribute("data-board") || "");
    frame.dataset.auto = "true";
    frame.style.height = "600px";
    target.appendChild(frame);
  });

  if (data.widget === "off") return;

  var side = data.position === "left" ? "left" : "right";
  var accent = /^#[0-9a-fA-F]{6}$/.test(data.color || "") ? data.color : "#ff2b87";

  var button = document.createElement("button");
  button.type = "button";
  var updates = data.widget === "changelog";
  button.textContent = data.label || (updates ? "What's new" : "Feedback");
  button.setAttribute("aria-haspopup", "dialog");
  button.style.cssText =
    "position:fixed;bottom:20px;" + side + ":20px;z-index:2147483646;border:0;border-radius:999px;padding:12px 20px;" +
    "font:600 14px/1 ui-sans-serif,system-ui,sans-serif;color:#fff;cursor:pointer;background:" + accent +
    ";box-shadow:0 8px 24px rgba(0,0,0,.25)";

  var panel = document.createElement("div");
  panel.setAttribute("role", "dialog");
  panel.hidden = true;
  panel.style.cssText =
    "position:fixed;bottom:76px;" + side + ":20px;z-index:2147483647;width:min(400px,calc(100vw - 40px));" +
    "height:min(620px,calc(100vh - 100px));border-radius:16px;overflow:hidden;background:#fff;" +
    "box-shadow:0 20px 60px rgba(0,0,0,.35)";

  var badge = null;
  var seenKey = "usercue:seen:" + origin;
  if (updates) {
    var bell = document.createElement("span");
    bell.setAttribute("aria-hidden", "true");
    bell.style.cssText = "display:inline-block;vertical-align:-3px;margin-right:8px;width:16px;height:16px";
    bell.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11V7a4 4 0 018 0v4l1 1.5H3L4 11zM6.5 14.5h3"/></svg>';
    button.insertBefore(bell, button.firstChild);
    badge = document.createElement("span");
    badge.hidden = true;
    badge.style.cssText =
      "position:absolute;top:-6px;right:-4px;min-width:18px;border-radius:999px;padding:2px 4px;" +
      "font:700 11px/14px ui-sans-serif,system-ui,sans-serif;text-align:center;background:#fff;color:#111;" +
      "box-shadow:0 2px 6px rgba(0,0,0,.3)";
    button.appendChild(badge);
    fetch(origin + "/api/embed/updates", { credentials: "omit" })
      .then(function (response) { return response.json(); })
      .then(function (feed) {
        var seen = Math.floor(Date.now() / 1000) - 30 * 86400;
        try { seen = Number(localStorage.getItem(seenKey)) || seen; } catch (error) {}
        var unread = feed.published.filter(function (at) { return at > seen; }).length;
        if (!unread) return;
        badge.textContent = unread > 9 ? "9+" : String(unread);
        badge.hidden = false;
        button.setAttribute("aria-label", button.textContent.replace(badge.textContent, "") + ", " + unread + " unread");
      })
      .catch(function () {});
  }

  var views = updates ? ["changelog"] : ["feedback"];
  if (updates && data.feedback === "on") views.push("feedback");

  var content = document.createElement("div");
  content.style.cssText = "display:flex;flex-direction:column;height:100%";
  var tabs = document.createElement("div");
  var body = document.createElement("div");
  body.style.cssText = "flex:1;min-height:0";
  if (views.length > 1) {
    tabs.style.cssText = "display:flex;gap:4px;padding:8px;border-bottom:1px solid #e4e4e7";
    content.appendChild(tabs);
  }
  content.appendChild(body);
  panel.appendChild(content);

  var pages = {};
  function show(kind) {
    if (!pages[kind]) {
      pages[kind] = createFrame(kind, kind === "feedback" ? data.board || "" : "");
      body.appendChild(pages[kind]);
    }
    views.forEach(function (view, index) {
      if (pages[view]) pages[view].style.display = view === kind ? "block" : "none";
      var tab = tabs.children[index];
      if (!tab) return;
      tab.setAttribute("aria-pressed", String(view === kind));
      tab.style.background = view === kind ? accent : "transparent";
      tab.style.color = view === kind ? "#fff" : "#52525b";
    });
  }

  if (views.length > 1) {
    views.forEach(function (view) {
      var tab = document.createElement("button");
      tab.type = "button";
      tab.textContent = view === "changelog" ? "What's new" : "Feedback";
      tab.style.cssText =
        "flex:1;border:0;border-radius:999px;padding:8px;cursor:pointer;" +
        "font:600 13px/1 ui-sans-serif,system-ui,sans-serif";
      tab.addEventListener("click", function () {
        show(view);
      });
      tabs.appendChild(tab);
    });
  }

  var shown = false;
  var motion = null;
  var closed = { opacity: 0, transform: "translateY(16px) scale(.94)" };
  var opened = { opacity: 1, transform: "none" };
  panel.style.transformOrigin = "bottom " + side;

  function animate(open) {
    if (motion) motion.cancel();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !panel.animate) {
      panel.hidden = !open;
      return;
    }
    panel.hidden = false;
    motion = panel.animate(open ? [closed, opened] : [opened, closed], {
      duration: open ? 220 : 140,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    if (!open) {
      motion.onfinish = function () {
        panel.hidden = true;
      };
    }
  }

  function toggle(open) {
    if (open === shown) return;
    shown = open;
    animate(open);
    if (open && badge) {
      badge.hidden = true;
      button.removeAttribute("aria-label");
      try { localStorage.setItem(seenKey, String(Math.floor(Date.now() / 1000))); } catch (error) {}
    }
    if (open && !body.firstChild) show(views[0]);
  }

  button.addEventListener("click", function () {
    toggle(!shown);
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") toggle(false);
  });

  document.body.appendChild(panel);
  document.body.appendChild(button);
})();
`;
