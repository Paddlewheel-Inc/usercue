import { useEffect, useRef, useState } from "react";
import { useMe } from "../lib/queries";

interface Leaving {
  href: string;
  newTab: boolean;
}

function externalLink(event: MouseEvent): Leaving | null {
  const anchor = (event.target as Element).closest("a");
  if (!anchor || anchor.isContentEditable) return null;
  const url = new URL(anchor.href, window.location.href);
  if (!/^https?:$/.test(url.protocol) || url.origin === window.location.origin) return null;
  const newTab =
    anchor.target === "_blank" ||
    event.button === 1 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    window.location.pathname.startsWith("/embed");
  return { href: url.href, newTab };
}

export function ExternalLinkNotice() {
  const { data: me } = useMe();
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.button > 1) return;
      const link = externalLink(event);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving(link);
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, []);

  useEffect(() => {
    if (leaving) dialog.current?.showModal();
  }, [leaving]);

  if (!leaving) return null;

  function proceed({ href, newTab }: Leaving) {
    setLeaving(null);
    if (newTab) window.open(href, "_blank", "noopener,noreferrer");
    else window.location.assign(href);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="leaving-title"
      className="card m-auto w-[min(24rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={() => setLeaving(null)}
    >
      <div className="flex flex-col gap-3">
        <p id="leaving-title" className="text-[13px] font-medium">
          Leave {me?.siteName}?
        </p>
        <p className="text-[12px] text-muted">This link goes to another site.</p>
        <p className="max-h-24 overflow-y-auto rounded-xl bg-hover/60 px-3 py-2 text-[12px] break-all">
          {leaving.href}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-quiet h-8 px-3" onClick={() => setLeaving(null)}>
            Cancel
          </button>
          <button type="button" className="btn-primary h-8 px-4" onClick={() => proceed(leaving)}>
            Continue
          </button>
        </div>
      </div>
    </dialog>
  );
}
