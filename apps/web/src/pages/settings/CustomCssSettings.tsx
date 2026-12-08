import { CUSTOM_CSS_LIMIT } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Check } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText } from "../../components/ui";
import { useCustomCss, useSaveCustomCss } from "../../lib/customize";

const PLACEHOLDER = `.uc-header {
  border-bottom: 1px solid var(--line);
}`;

export function CustomCssSettings() {
  const { data } = useCustomCss();
  const save = useSaveCustomCss();
  const [css, setCss] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data) setCss(data.css);
  }, [data]);

  if (!data) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(css, {
      onSuccess: () => {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2000);
      },
    });
  }

  const locked = !data.allowed;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Custom CSS">
        Styles added to the public board, roadmap, changelog, and embeds. Admin and account pages
        never load them, so a mistake can’t lock you out. Target <code>.uc-public</code>,{" "}
        <code>.uc-header</code>, <code>.uc-main</code>, <code>.uc-footer</code>, and{" "}
        <code>.uc-embed</code>, or change colours with variables such as <code>--bg</code>,{" "}
        <code>--surface</code>, <code>--fg</code>, and <code>--accent</code>.
      </SectionHead>
      <textarea
        className="input h-auto min-h-48 resize-y rounded-2xl py-2.5 font-mono text-[12px] leading-5"
        value={css}
        onChange={(e) => setCss(e.target.value)}
        maxLength={CUSTOM_CSS_LIMIT}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        disabled={locked && !data.css}
        aria-label="Custom CSS"
        rows={10}
      />
      {locked && (
        <p className="text-[12px] text-muted">
          {data.lockedMessage} This instance is on the {data.planLabel} plan.
          {data.css
            ? " Saved styles stay off until you upgrade. To remove them, empty the box and save."
            : ""}
        </p>
      )}
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <span className="text-[11px] text-faint tabular-nums">
          {css.length.toLocaleString()} / {CUSTOM_CSS_LIMIT.toLocaleString()}
        </span>
        <button
          type="submit"
          className="btn-primary"
          disabled={
            save.isPending || css.trim() === data.css.trim() || (locked && css.trim() !== "")
          }
        >
          {saved && !save.error ? (
            <>
              <Check width={12} height={12} />
              Saved
            </>
          ) : (
            "Save"
          )}
        </button>
      </div>
    </form>
  );
}
