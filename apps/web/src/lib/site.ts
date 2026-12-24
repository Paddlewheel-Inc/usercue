export function applyFavicon(faviconUrl: string) {
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon && icon.getAttribute("href") !== faviconUrl) {
    icon.removeAttribute("type");
    icon.href = faviconUrl;
  }
  try {
    localStorage.setItem("usercue-favicon", faviconUrl);
  } catch {}
}
