import {
  DISCORD_EMBED_INFO,
  DISCORD_EMBED_KINDS,
  DISCORD_EMBED_LIMITS,
  DISCORD_EMBED_TEXT_FIELDS,
  DISCORD_PLACEHOLDER_LABELS,
  type DiscordEmbedKind,
  type DiscordEmbedTemplate,
  fillTemplate,
  unknownEmbedPlaceholders,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import {
  useDiscordEmbeds,
  useResetDiscordEmbed,
  useSaveDiscordEmbed,
} from "../../lib/discordEmbeds";
import { useWorkflow } from "../../lib/workflow";

const LINES: { id: "title" | "author" | "footer"; label: string }[] = [
  { id: "author", label: "Author line" },
  { id: "title", label: "Title" },
  { id: "footer", label: "Footer" },
];

function EmbedPreview({
  kind,
  template,
}: {
  kind: DiscordEmbedKind;
  template: DiscordEmbedTemplate;
}) {
  const sample = DISCORD_EMBED_INFO[kind].sample;
  const { all: statuses } = useWorkflow();
  const statusColor =
    kind === "suggestion" ? statuses.find((status) => status.name === sample.status)?.color : null;
  const fill = (text: string) => fillTemplate(text, sample).trim();
  const author = fill(template.author);
  const footer = fill(template.footer);
  const description = fill(template.description);
  const fields =
    kind === "suggestion"
      ? [
          { name: "📄 Category", value: sample.board ?? "", inline: true },
          { name: "📊 Status", value: sample.status ?? "", inline: true },
          { name: "🔼 Votes", value: sample.votes ?? "", inline: false },
        ]
      : [{ name: "👥 Contributors", value: sample.contributors ?? "", inline: false }];

  return (
    <div
      className="flex flex-col gap-1.5 rounded-lg border border-l-4 bg-hover/40 px-4 py-3"
      style={{ borderLeftColor: template.color || statusColor || "var(--color-accent)" }}
    >
      {author && <p className="text-[12px] font-semibold">{author}</p>}
      <p className="text-[14px] font-semibold text-accent-text">
        {fill(template.title) || sample.title}
      </p>
      {description && <p className="whitespace-pre-line text-[13px] text-muted">{description}</p>}
      {template.fields && (
        <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-2">
          {fields.map((field) => (
            <div key={field.name} className={field.inline ? "" : "col-span-2"}>
              <p className="text-[12px] font-semibold">{field.name}</p>
              <p className="text-[12px] text-muted">{field.value}</p>
            </div>
          ))}
        </div>
      )}
      {template.image && (
        <div className="mt-1 flex h-24 items-center justify-center rounded-md bg-hover text-[11px] text-faint">
          First image
        </div>
      )}
      {footer && <p className="mt-1 text-[11px] text-faint">{footer}</p>}
    </div>
  );
}

export function DiscordEmbedSettings() {
  const { data } = useDiscordEmbeds();
  const save = useSaveDiscordEmbed();
  const reset = useResetDiscordEmbed();
  const toast = useToast();
  const [kind, setKind] = useState<DiscordEmbedKind>("suggestion");
  const [fields, setFields] = useState<DiscordEmbedTemplate>(
    DISCORD_EMBED_INFO.suggestion.defaults,
  );

  useEffect(() => {
    if (data) setFields(data[kind].template);
  }, [data, kind]);

  if (!data) return null;
  const info = DISCORD_EMBED_INFO[kind];
  const saved = data[kind];
  const changed = JSON.stringify(fields) !== JSON.stringify(saved.template);
  const unknown = [
    ...new Set(
      DISCORD_EMBED_TEXT_FIELDS.flatMap((field) => unknownEmbedPlaceholders(kind, fields[field])),
    ),
  ];
  const set = (patch: Partial<DiscordEmbedTemplate>) =>
    setFields((current) => ({ ...current, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { kind, template: fields },
      { onSuccess: () => toast({ message: "Discord message saved." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Discord messages">
        Change what the Discord embeds say and how they look. Messages already in the channel change
        the next time UserCue edits them.
      </SectionHead>
      <Select
        label="Message"
        value={kind}
        options={DISCORD_EMBED_KINDS.map((id) => ({
          value: id,
          label: DISCORD_EMBED_INFO[id].label,
        }))}
        onChange={(value) => {
          if (value === kind) return;
          if (changed && !confirm("Discard your changes to this message?")) return;
          setKind(value as DiscordEmbedKind);
        }}
      />
      <p className="px-1 text-[12px] text-muted">{info.when}</p>
      <div className="flex flex-wrap gap-1.5 px-1">
        {info.placeholders.map((name) => (
          <span
            key={name}
            className="rounded-full bg-hover px-2 py-0.5 font-mono text-[11px] text-muted"
          >
            {`{${name}}`}{" "}
            <span className="font-sans text-faint">{DISCORD_PLACEHOLDER_LABELS[name]}</span>
          </span>
        ))}
      </div>
      {LINES.map((line) => (
        <label key={line.id} className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">{line.label}</span>
          <input
            className="input"
            value={fields[line.id]}
            required={line.id === "title"}
            maxLength={DISCORD_EMBED_LIMITS[line.id]}
            placeholder={line.id === "title" ? info.defaults.title : "Leave empty to hide it"}
            onChange={(e) => set({ [line.id]: e.target.value })}
          />
        </label>
      ))}
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Description</span>
        <textarea
          className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
          rows={3}
          value={fields.description}
          maxLength={DISCORD_EMBED_LIMITS.description}
          placeholder="Leave empty to hide it"
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Checkbox
          checked={fields.color === ""}
          onChange={(auto) => set({ color: auto ? "" : "#5865f2" })}
        >
          {info.colorLabel}
        </Checkbox>
        {fields.color !== "" && (
          <label className="inline-flex items-center gap-2 text-[11px] text-muted">
            <input
              type="color"
              aria-label="Embed colour"
              value={fields.color}
              onChange={(e) => set({ color: e.target.value })}
              className="size-7 cursor-pointer overflow-hidden rounded-lg border border-line bg-transparent p-0.5"
            />
            {fields.color}
          </label>
        )}
        <Checkbox checked={fields.fields} onChange={(shown) => set({ fields: shown })}>
          {info.fieldsLabel}
        </Checkbox>
        <Checkbox checked={fields.image} onChange={(shown) => set({ image: shown })}>
          {info.imageLabel}
        </Checkbox>
      </div>
      {unknown.length > 0 && (
        <p className="px-1 text-[12px] text-rose-600">
          This message can't use {unknown.map((name) => `{${name}}`).join(", ")}.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <p className="px-1 text-[11px] text-faint">Preview</p>
        <EmbedPreview kind={kind} template={fields} />
      </div>
      <div className="flex items-center gap-2">
        <ErrorText error={save.error ?? reset.error} />
        <div className="flex-1" />
        {saved.custom && (
          <button
            type="button"
            className="btn-quiet"
            disabled={reset.isPending}
            onClick={() =>
              reset.mutate(kind, {
                onSuccess: () => toast({ message: "Discord message reset." }),
              })
            }
          >
            Reset to default
          </button>
        )}
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || !changed || unknown.length > 0 || !fields.title.trim()}
        >
          Save message
        </button>
      </div>
    </form>
  );
}
