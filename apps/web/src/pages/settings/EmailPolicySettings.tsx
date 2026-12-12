import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { useEmailPolicy, useSaveEmailPolicy } from "../../lib/emailPolicyQueries";

export function EmailTypeSettings() {
  const { data, error } = useEmailPolicy();
  const save = useSaveEmailPolicy();
  if (!data) return <ErrorText error={error} />;

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Email types">
        Choose which emails the workspace sends. People can still turn off updates for themselves
        from their account page.
      </SectionHead>
      <div className="flex flex-col gap-2">
        {data.kinds.map((kind) => (
          <Checkbox
            key={kind.id}
            checked={kind.enabled}
            disabled={save.isPending}
            onChange={(enabled) => save.mutate({ kinds: { [kind.id]: enabled } })}
          >
            <span className="flex flex-col">
              <span>{kind.label}</span>
              <span className="text-[11px] text-muted">{kind.description}</span>
            </span>
          </Checkbox>
        ))}
      </div>
      <ErrorText error={save.error} />
    </section>
  );
}

export function EmailLimitSettings() {
  const { data } = useEmailPolicy();
  const save = useSaveEmailPolicy();
  const toast = useToast();
  const [hourly, setHourly] = useState("0");
  const [daily, setDaily] = useState("0");

  useEffect(() => {
    if (!data) return;
    setHourly(String(data.limits.hourly));
    setDaily(String(data.limits.daily));
  }, [data?.limits]);

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      { limits: { hourly: Number(hourly) || 0, daily: Number(daily) || 0 } },
      { onSuccess: () => toast({ message: "Email limits saved." }) },
    );
  }

  const limited = data.limits.hourly > 0 || data.limits.daily > 0;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Email limits">
        Cap how many emails the workspace sends, for mail providers with sending limits. Above the
        cap, updates for each person are held and sent later as one summary email. Leave both at 0
        for no limit.
      </SectionHead>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Per hour</span>
          <input
            className="input"
            type="number"
            min={0}
            step={1}
            value={hourly}
            onChange={(e) => setHourly(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Per day</span>
          <input
            className="input"
            type="number"
            min={0}
            step={1}
            value={daily}
            onChange={(e) => setDaily(e.target.value)}
          />
        </label>
      </div>
      <p className="px-1 text-[11px] text-muted">
        Sent in the last hour: {data.usage.hour}. Last day: {data.usage.day}.
        {limited || data.held > 0
          ? ` Waiting for a summary: ${data.held} ${data.held === 1 ? "update" : "updates"}.`
          : ""}
      </p>
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}
