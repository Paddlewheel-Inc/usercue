import { useRef, useState } from "react";
import { usePostCard, useSavePostCard } from "../lib/queries";
import { ErrorText } from "./ui";

export function PostCardTemplate() {
  const { data } = usePostCard();
  const save = useSavePostCard();
  const input = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);

  function change(svg: string | null) {
    save.mutate(svg, { onSuccess: () => setVersion((current) => current + 1) });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-[12px] leading-5 text-muted">
        Design your own card for posts. Download the SVG, edit it, then upload it. Rectangles named
        title, description, status, board, author or site are filled from each post, using the
        rectangle's colour for the text. Text such as {"{title}"} works too.
      </p>
      <img
        src={`/api/settings/post-card/preview.png?v=${version}`}
        alt="Sample post card"
        className="aspect-[1200/630] w-full max-w-sm rounded-2xl bg-hover"
      />
      <div className="flex flex-wrap gap-2">
        <a href="/api/settings/post-card/template.svg" download className="btn-ghost h-8 px-3">
          Download SVG
        </a>
        <button
          type="button"
          className="btn-ghost h-8 px-3"
          disabled={save.isPending}
          onClick={() => input.current?.click()}
        >
          Upload SVG
        </button>
        {data?.custom && (
          <button
            type="button"
            className="btn-quiet h-8 px-3"
            disabled={save.isPending}
            onClick={() => change(null)}
          >
            Use the default card
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept=".svg,image/svg+xml"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void file.text().then(change);
            event.target.value = "";
          }}
        />
      </div>
      <ErrorText error={save.error} />
    </div>
  );
}
