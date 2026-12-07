import { markdownToHtml } from "@usercue/shared";
import { useState } from "react";
import { ChevronDown } from "./icons";
import { RichText } from "./RichText";

export function BoardGuidelines({ markdown }: { markdown: string }) {
  const [open, setOpen] = useState(true);
  const text = markdown.trim();
  if (!text) return null;

  return (
    <section className="rounded-2xl bg-hover/55 px-4 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 text-left text-[13px] font-medium"
      >
        Posting guidelines
        <ChevronDown
          width={14}
          height={14}
          className={`text-faint transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-2 text-[13px] leading-6 text-muted">
          <RichText html={markdownToHtml(text, { headings: true })} />
        </div>
      )}
    </section>
  );
}
