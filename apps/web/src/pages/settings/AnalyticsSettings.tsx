import { type FormEvent, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { useSaveSettings, useSettings } from "../../lib/queries";

const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/i;

function IdForm({ saved }: { saved: string }) {
  const save = useSaveSettings();
  const toast = useToast();
  const [value, setValue] = useState(saved);
  const clean = value.trim();
  const valid = clean === "" || MEASUREMENT_ID.test(clean);
  const changed = clean.toUpperCase() !== saved;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(clean ? { analyticsId: clean } : { analyticsId: "", analyticsEnabled: false }, {
      onSuccess: () =>
        toast({ message: clean ? "Measurement ID saved." : "Measurement ID removed." }),
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input
        className="input max-w-xs font-mono uppercase placeholder:normal-case"
        placeholder="G-XXXXXXXXXX"
        aria-label="Measurement ID"
        value={value}
        maxLength={24}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setValue(e.target.value)}
      />
      {!valid && (
        <p className="text-[12px] text-rose-500">
          Measurement IDs start with G- followed by letters and numbers.
        </p>
      )}
      <div>
        <button
          type="submit"
          className="btn-primary h-8 px-4"
          disabled={!valid || !changed || save.isPending}
        >
          Save
        </button>
      </div>
      <ErrorText error={save.error} />
    </form>
  );
}

export function AnalyticsSettings() {
  const { data, isLoading, error } = useSettings();
  const save = useSaveSettings();

  if (isLoading) return null;
  if (error || !data) return <ErrorText error={error} />;
  const { enabled, id } = data.analytics;

  return (
    <div className="flex flex-col gap-9">
      <section className="flex flex-col gap-4">
        <SectionHead title="Google Analytics">
          Add a Google Analytics 4 measurement ID to count visits and page views. Find it in
          Analytics under Admin, Data streams, your web stream.
        </SectionHead>
        <IdForm key={id ?? ""} saved={id ?? ""} />
      </section>

      <section className="flex flex-col gap-3">
        <Checkbox
          checked={enabled && Boolean(id)}
          disabled={!id || save.isPending}
          onChange={(value) => save.mutate({ analyticsEnabled: value })}
        >
          Send page views to Google Analytics
        </Checkbox>
        <ul className="flex flex-col gap-1.5 pl-7 text-[11px] leading-5 text-faint">
          <li>
            The cookie banner asks visitors to accept or decline. Nothing loads until they accept.
          </li>
          <li>Team members, the admin area and embedded widgets are not tracked.</li>
          <li>
            Google sets <code>_ga</code> cookies and receives visit data. Mention it in your privacy
            policy.
          </li>
        </ul>
        <ErrorText error={save.error} />
      </section>
    </div>
  );
}
