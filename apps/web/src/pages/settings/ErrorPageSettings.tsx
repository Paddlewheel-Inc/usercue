import { ERROR_PAGE_DEFAULTS, ERROR_PAGE_LIMITS } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Check } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText } from "../../components/ui";
import { useErrorPages, useSaveErrorPages } from "../../lib/customize";

const AREA = "input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5";

function Field({
  label,
  value,
  onChange,
  max,
  placeholder,
  long,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  placeholder: string;
  long?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-[11px] text-muted">{label}</span>
      {long ? (
        <textarea
          className={AREA}
          value={value}
          rows={3}
          maxLength={max}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          className="input"
          value={value}
          maxLength={max}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

export function ErrorPageSettings() {
  const { data } = useErrorPages();
  const save = useSaveErrorPages();
  const [enabled, setEnabled] = useState(false);
  const [notFoundTitle, setNotFoundTitle] = useState("");
  const [notFoundMessage, setNotFoundMessage] = useState("");
  const [errorTitle, setErrorTitle] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.notFound.enabled);
    setNotFoundTitle(data.notFound.title);
    setNotFoundMessage(data.notFound.message);
    setErrorTitle(data.error.title);
    setErrorMessage(data.error.message);
  }, [data]);

  if (!data) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      {
        notFound: { enabled, title: notFoundTitle, message: notFoundMessage },
        error: { title: errorTitle, message: errorMessage },
      },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Error pages">
        What people see when a link goes nowhere or a page can’t load. Leave the text empty to use
        the defaults.
      </SectionHead>
      <Checkbox checked={enabled} onChange={setEnabled}>
        <span className="flex flex-col gap-0.5">
          <span>Show a Not found page</span>
          <span className="text-[11px] text-muted">
            Links that don’t match a page show your heading and message instead of sending people to
            the board.
          </span>
        </span>
      </Checkbox>
      {enabled && (
        <>
          <Field
            label="Not found heading"
            value={notFoundTitle}
            onChange={setNotFoundTitle}
            max={ERROR_PAGE_LIMITS.title}
            placeholder={ERROR_PAGE_DEFAULTS.notFoundTitle}
          />
          <Field
            label="Not found message"
            value={notFoundMessage}
            onChange={setNotFoundMessage}
            max={ERROR_PAGE_LIMITS.message}
            placeholder={ERROR_PAGE_DEFAULTS.notFoundMessage}
            long
          />
        </>
      )}
      <Field
        label="Load error heading"
        value={errorTitle}
        onChange={setErrorTitle}
        max={ERROR_PAGE_LIMITS.title}
        placeholder={ERROR_PAGE_DEFAULTS.errorTitle}
      />
      <Field
        label="Load error message"
        value={errorMessage}
        onChange={setErrorMessage}
        max={ERROR_PAGE_LIMITS.message}
        placeholder="Optional. For example, where to report a problem."
        long
      />
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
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
