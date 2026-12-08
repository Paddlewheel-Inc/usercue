import { CUSTOM_CSS_LIMIT } from "@usercue/shared";
import { type FormEvent, Fragment, useEffect, useState } from "react";
import { Check } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText } from "../../components/ui";
import { useCustomCss, useSaveCustomCss } from "../../lib/customize";
import {
  DARK_THEME_SELECTOR,
  SUPPORTED_CLASSES,
  SUPPORTED_VARIABLES,
} from "../../lib/supportedCss";

const PLACEHOLDER = `.uc-header {
  border-bottom: 1px solid var(--line);
}`;

function CodeList({ items }: { items: { code: string; title: string }[] }) {
  return items.map((item, index) => (
    <Fragment key={item.code}>
      {index > 0 && (index === items.length - 1 ? ", and " : ", ")}
      <code title={item.title}>{item.code}</code>
    </Fragment>
  ));
}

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
        never load them, so a mistake can’t lock you out.
      </SectionHead>
      <p className="text-[12px] text-muted">
        Target these classes:{" "}
        <CodeList items={SUPPORTED_CLASSES.map((c) => ({ code: `.${c.name}`, title: c.wraps }))} />.
        Change colours with these variables:{" "}
        <CodeList items={SUPPORTED_VARIABLES.map((v) => ({ code: v.name, title: v.colour }))} />.
        For dark mode only, start a selector with <code>{DARK_THEME_SELECTOR}</code>. Only these are
        supported. Anything else, such as Tailwind utility classes, can change in any release.
      </p>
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
