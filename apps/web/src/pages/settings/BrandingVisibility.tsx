import { SectionHead } from "../../components/SectionHead";
import { Checkbox, ErrorText } from "../../components/ui";
import { useBrandingVisibility, useSaveBrandingVisibility } from "../../lib/customize";

export function BrandingVisibility() {
  const { data } = useBrandingVisibility();
  const save = useSaveBrandingVisibility();

  if (!data) return null;

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="UserCue branding">
        Remove the UserCue and Paddlewheel links from the footer, and use your own name in the
        header and in invite emails.
      </SectionHead>
      <Checkbox
        checked={data.hidden}
        disabled={!data.allowed || save.isPending}
        onChange={(checked) => save.mutate(checked)}
      >
        Hide UserCue branding
      </Checkbox>
      {!data.allowed && (
        <p className="text-[12px] text-muted">
          {data.lockedMessage} This instance is on the {data.planLabel} plan.
        </p>
      )}
      <ErrorText error={save.error} />
    </section>
  );
}
