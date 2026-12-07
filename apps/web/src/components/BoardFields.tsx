import {
  type BoardField,
  FIELD_LIMITS,
  type FieldKind,
  type FieldValue,
  fieldValueText,
} from "@usercue/shared";
import { AutoTextarea } from "./AutoTextarea";
import { Select } from "./Select";
import { Checkbox } from "./ui";

export type Answers = Record<string, string | boolean>;

const NONE = "__none";
const STAFF_ONLY_NOTE = "Only the team sees this answer, and you can when signed in.";

export function FieldInput({
  field,
  value,
  onChange,
}: {
  field: BoardField;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const text = typeof value === "string" ? value : "";
  const id = `field-${field.id}`;

  if (field.kind === "checkbox") {
    return (
      <Checkbox checked={value === true} onChange={onChange}>
        <span>
          {field.label}
          {field.required && <span className="text-rose-500"> *</span>}
          {field.help && <span className="block text-[12px] text-muted">{field.help}</span>}
          {field.staffOnly && (
            <span className="block text-[12px] text-faint">{STAFF_ONLY_NOTE}</span>
          )}
        </span>
      </Checkbox>
    );
  }

  let control: React.ReactNode;
  if (field.kind === "select") {
    control = (
      <Select
        label={field.label}
        value={text || NONE}
        onChange={(next) => onChange(next === NONE ? "" : next)}
        options={[
          { value: NONE, label: field.required ? "Choose one" : "No answer" },
          ...field.options.map((option) => ({ value: option, label: option })),
        ]}
      />
    );
  } else if (field.kind === "long_text") {
    control = (
      <AutoTextarea
        id={id}
        className="input h-auto min-h-20 rounded-2xl py-2.5 leading-5"
        value={text}
        maxLength={FIELD_LIMITS.longText}
        required={field.required}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  } else {
    control = (
      <input
        id={id}
        className="input"
        type={field.kind === "number" ? "number" : field.kind === "url" ? "url" : "text"}
        inputMode={field.kind === "number" ? "decimal" : undefined}
        step={field.kind === "number" ? "any" : undefined}
        placeholder={field.kind === "url" ? "https://" : undefined}
        value={text}
        maxLength={field.kind === "url" ? FIELD_LIMITS.url : FIELD_LIMITS.shortText}
        required={field.required}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12.5px] font-medium">
        {field.label}
        {field.required ? (
          <span className="text-rose-500"> *</span>
        ) : (
          <span className="font-normal text-faint"> (optional)</span>
        )}
      </label>
      {field.help && <p className="-mt-1 text-[12px] text-muted">{field.help}</p>}
      {field.staffOnly && <p className="-mt-1 text-[12px] text-faint">{STAFF_ONLY_NOTE}</p>}
      {control}
    </div>
  );
}

export function answersPayload(fields: BoardField[], answers: Answers) {
  const out: Record<string, string | boolean> = {};
  for (const field of fields) {
    const value = answers[String(field.id)];
    if (value === undefined || value === "" || value === false) continue;
    out[String(field.id)] = typeof value === "string" ? value.trim() : value;
  }
  return out;
}

export function missingAnswers(fields: BoardField[], answers: Answers) {
  return fields.filter((field) => {
    if (!field.required) return false;
    const value = answers[String(field.id)];
    return value === undefined || value === false || (typeof value === "string" && !value.trim());
  });
}

function ValueText({ kind, value }: { kind: FieldKind; value: FieldValue }) {
  const text = fieldValueText(kind, value);
  if (kind === "url" && /^https?:\/\//i.test(text)) {
    return (
      <a
        href={text}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        className="break-all text-accent-text hover:underline"
      >
        {text}
      </a>
    );
  }
  return <span className="break-words whitespace-pre-line">{text}</span>;
}

export function FieldValues({
  fields,
}: {
  fields: {
    id: number;
    label: string;
    kind: FieldKind;
    value: FieldValue;
    staffOnly?: boolean;
    shownInPost?: boolean;
  }[];
}) {
  const shown = fields.filter(
    (field) => !field.shownInPost && fieldValueText(field.kind, field.value),
  );
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-2xl bg-hover/60 px-4 py-3 text-[13px] leading-5">
      {shown.map((field) => (
        <div key={field.id} className="contents">
          <dt className="text-muted">
            {field.label}
            {field.staffOnly && <span className="block text-[11px] text-faint">Staff only</span>}
          </dt>
          <dd className="min-w-0">
            <ValueText kind={field.kind} value={field.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
