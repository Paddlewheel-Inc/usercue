import {
  EMAIL_PLACEHOLDER_LABELS,
  EMAIL_SAMPLE_VALUES,
  EMAIL_TEMPLATE_INFO,
  EMAIL_TEMPLATE_KINDS,
  EMAIL_TEMPLATE_LIMITS,
  type EmailTemplate,
  type EmailTemplateField,
  type EmailTemplateKind,
  fillTemplate,
  unknownPlaceholders,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { SettingsText } from "../../components/SettingsText";
import { ErrorText, useToast } from "../../components/ui";
import { useEmailTemplates, useSaveEmailTemplate } from "../../lib/emailTemplates";

const BLANK: EmailTemplate = { sender: "", subject: "", heading: "", message: "", button: "" };

const FIELDS: { id: Exclude<EmailTemplateField, "message">; label: string }[] = [
  { id: "subject", label: "Subject" },
  { id: "heading", label: "Heading" },
  { id: "button", label: "Button" },
];

export function EmailTemplateSettings() {
  const { data } = useEmailTemplates();
  const save = useSaveEmailTemplate();
  const toast = useToast();
  const [kind, setKind] = useState<EmailTemplateKind>("status");
  const [fields, setFields] = useState<EmailTemplate>(BLANK);

  useEffect(() => {
    if (data) setFields(data.templates[kind]);
  }, [data, kind]);

  if (!data) return null;
  const info = EMAIL_TEMPLATE_INFO[kind];
  const saved = data.templates[kind];
  const changed = (Object.keys(BLANK) as EmailTemplateField[]).some(
    (field) => fields[field] !== saved[field],
  );
  const customised = (Object.keys(BLANK) as EmailTemplateField[]).some(
    (field) => saved[field] !== "",
  );
  const unknown = [
    ...new Set(
      (Object.keys(BLANK) as EmailTemplateField[]).flatMap((field) =>
        unknownPlaceholders(kind, fields[field]),
      ),
    ),
  ];
  const set = (field: EmailTemplateField, value: string) =>
    setFields((current) => ({ ...current, [field]: value }));
  const defaults =
    kind === "invite" && data.watermark
      ? { ...info.defaults, subject: "You're invited to a UserCue workspace" }
      : info.defaults;
  const sample =
    kind === "shipped" ? { ...EMAIL_SAMPLE_VALUES, status: "Complete" } : EMAIL_SAMPLE_VALUES;
  const pick = (field: EmailTemplateField) => fields[field].trim() || defaults[field];
  const fill = (text: string) => fillTemplate(text, sample);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { kind, template: fields },
      { onSuccess: () => toast({ message: "Email template saved." }) },
    );
  }

  function reset() {
    save.mutate(
      { kind, template: BLANK },
      { onSuccess: () => toast({ message: "Email template reset." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Email templates">
        Change the wording and sender name of the emails people get. Empty fields use the default
        wording.
      </SectionHead>
      <Select
        label="Email"
        value={kind}
        options={EMAIL_TEMPLATE_KINDS.map((id) => ({
          value: id,
          label: EMAIL_TEMPLATE_INFO[id].label,
        }))}
        onChange={(value) => {
          if (value === kind) return;
          if (changed && !confirm("Discard your changes to this email?")) return;
          setKind(value as EmailTemplateKind);
        }}
      />
      <p className="px-1 text-[12px] text-muted">{info.when}</p>
      <div className="flex flex-wrap gap-1.5 px-1">
        {info.placeholders.map((name) => (
          <span
            key={name}
            title={EMAIL_PLACEHOLDER_LABELS[name]}
            className="rounded-full bg-hover px-2 py-0.5 font-mono text-[11px] text-muted"
          >
            {`{${name}}`}{" "}
            <span className="font-sans text-faint">{EMAIL_PLACEHOLDER_LABELS[name]}</span>
          </span>
        ))}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Sender name</span>
        <input
          className="input"
          value={fields.sender}
          maxLength={EMAIL_TEMPLATE_LIMITS.sender}
          placeholder="The name in your From address"
          onChange={(e) => set("sender", e.target.value)}
        />
      </label>
      {FIELDS.map((field) => (
        <label key={field.id} className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">{field.label}</span>
          <input
            className="input"
            value={fields[field.id]}
            maxLength={EMAIL_TEMPLATE_LIMITS[field.id]}
            placeholder={defaults[field.id]}
            onChange={(e) => set(field.id, e.target.value)}
          />
        </label>
      ))}
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Message</span>
        <textarea
          className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
          rows={3}
          value={fields.message}
          maxLength={EMAIL_TEMPLATE_LIMITS.message}
          placeholder={defaults.message}
          onChange={(e) => set("message", e.target.value)}
        />
      </label>
      {unknown.length > 0 && (
        <p className="px-1 text-[12px] text-rose-600">
          This email can't use {unknown.map((name) => `{${name}}`).join(", ")}.
        </p>
      )}

      <div className="flex flex-col gap-1 rounded-2xl border px-4 py-3.5">
        <p className="text-[11px] text-faint">Preview</p>
        <p className="truncate text-[12px] text-muted">
          From: {fill(fields.sender).trim() || "your From address"}
        </p>
        <p className="truncate text-[13px] font-medium">{fill(pick("subject"))}</p>
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-[14px] font-semibold">{fill(pick("heading"))}</p>
          <p className="whitespace-pre-line text-[13px] text-muted">{fill(pick("message"))}</p>
          <span className="w-fit rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-white">
            {fill(pick("button"))}
          </span>
          {data.watermark && (customised || changed) && (
            <p className="text-[11px] text-faint">Sent with UserCue</p>
          )}
        </div>
      </div>
      {data.watermark && (
        <p className="px-1 text-[11px] text-faint">
          <SettingsText text="Customised emails end with a small “Sent with UserCue” line. To remove it, turn on Hide UserCue branding in Settings, Branding." />
        </p>
      )}

      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        {customised && (
          <button type="button" className="btn-quiet" disabled={save.isPending} onClick={reset}>
            Reset to default
          </button>
        )}
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || !changed || unknown.length > 0}
        >
          Save email
        </button>
      </div>
    </form>
  );
}
