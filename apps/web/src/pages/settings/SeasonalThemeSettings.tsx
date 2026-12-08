import { activeSeason, SEASON_LABELS, SEASONAL_THEMES, type SeasonalTheme } from "@usercue/shared";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import { useSaveSeason, useSeasonSettings } from "../../lib/customize";

const OPTIONS = SEASONAL_THEMES.map((value) => ({ value, label: SEASON_LABELS[value] }));

function status(theme: SeasonalTheme): string {
  if (theme === "off") return "No seasonal decorations show.";
  const season = activeSeason(theme);
  if (theme === "auto") {
    return season
      ? `${SEASON_LABELS[season]} decorations are showing now.`
      : "Nothing is showing now. Decorations appear in December for Christmas, from 15 October for Halloween, and from Palm Sunday to Easter Monday.";
  }
  return `${SEASON_LABELS[theme]} decorations show until you change this.`;
}

export function SeasonalThemeSettings() {
  const { data } = useSeasonSettings();
  const save = useSaveSeason();

  if (!data) return null;

  const update = (patch: Partial<typeof data>) => save.mutate({ ...data, ...patch });
  const off = data.theme === "off";

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Seasonal theme">
        Festive touches on the public board and embeds, such as Santa hats on role icons and falling
        snow. The admin area never shows them. Visitors can hide them from the footer, and falling
        effects stay off for anyone who prefers reduced motion.
      </SectionHead>
      <div className="w-56">
        <Select
          label="Seasonal theme"
          value={data.theme}
          options={OPTIONS}
          disabled={save.isPending}
          onChange={(theme) => update({ theme })}
        />
      </div>
      <p className="text-[12px] text-muted">{status(data.theme)}</p>
      <Checkbox
        checked={data.hats}
        disabled={off || save.isPending}
        onChange={(hats) => update({ hats })}
      >
        Hats on role icons
      </Checkbox>
      <Checkbox
        checked={data.effects}
        disabled={off || save.isPending}
        onChange={(effects) => update({ effects })}
      >
        Falling snow, leaves, or petals
      </Checkbox>
      <ErrorText error={save.error} />
    </section>
  );
}
