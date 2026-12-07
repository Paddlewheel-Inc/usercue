import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText } from "../../components/ui";
import { useEmailPolicy, useSaveEmailPolicy } from "../../lib/emailPolicyQueries";

export function EmailTypeSettings() {
  const { data } = useEmailPolicy();
  const save = useSaveEmailPolicy();
  if (!data) return null;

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
