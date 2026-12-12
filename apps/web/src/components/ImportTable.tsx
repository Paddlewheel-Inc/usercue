import { guessMapping, IMPORT_LIMITS, type Mapping, readTable, type Table } from "@usercue/shared";
import { sha256 } from "hash-wasm";
import { type ReactNode, useRef, useState } from "react";
import { Select } from "./Select";
import { ErrorText } from "./ui";

interface Outcome {
  imported: number;
  skipped: number;
  invalid?: number;
}

export interface ExtraField {
  key: string;
  label: string;
}

interface ImportTableProps<F extends string, R> {
  fields: Record<F, readonly string[]>;
  labels: Record<F, string>;
  required: NoInfer<F>;
  noun: string;
  toRow: (values: Record<F, string>, extra: Record<string, string>) => R | null;
  extraFields?: ExtraField[];
  extraTitle?: ReactNode;
  weigh?: (row: R) => number;
  send: (rows: R[], importId: string, offset: number) => Promise<Outcome>;
  onFinished: (imported: number) => void;
}

const simplify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function invalidNote(count: number) {
  return count === 1
    ? "Left 1 field answer empty because it did not fit the field type."
    : `Left ${count.toLocaleString()} field answers empty because they did not fit the field type.`;
}

function batches<R>(rows: R[], weigh: (row: R) => number): R[][] {
  const result: R[][] = [];
  let current: R[] = [];
  let weight = 0;
  for (const row of rows) {
    const next = weigh(row);
    if (current.length >= IMPORT_LIMITS.batch || weight + next > IMPORT_LIMITS.votes) {
      result.push(current);
      current = [];
      weight = 0;
    }
    current.push(row);
    weight += next;
  }
  if (current.length > 0) result.push(current);
  return result;
}

export function ImportTable<F extends string, R>({
  fields,
  labels,
  required,
  noun,
  toRow,
  weigh = () => 0,
  send,
  onFinished,
  extraFields = [],
  extraTitle,
}: ImportTableProps<F, R>) {
  const input = useRef<HTMLInputElement>(null);
  const [table, setTable] = useState<Table | null>(null);
  const [mapping, setMapping] = useState<Mapping<F> | null>(null);
  const [extraMapping, setExtraMapping] = useState<Record<string, string | null>>({});
  const [error, setError] = useState<Error | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  function reset() {
    setTable(null);
    setMapping(null);
    setExtraMapping({});
    setError(null);
    setProgress(null);
    setOutcome(null);
  }

  async function pick(file: File) {
    reset();
    try {
      const parsed = readTable(await file.text());
      if (parsed.rows.length === 0) throw new Error("That file has no rows.");
      if (parsed.rows.length > IMPORT_LIMITS.rows) {
        throw new Error(`Import up to ${IMPORT_LIMITS.rows.toLocaleString()} rows at a time.`);
      }
      setTable(parsed);
      setMapping(guessMapping(parsed.headers, fields));
    } catch (err) {
      setError(err instanceof Error ? err : new Error("Could not read that file."));
    }
  }

  const extraColumn = (key: string): string | null => {
    if (key in extraMapping) return extraMapping[key] ?? null;
    if (!table || !mapping) return null;
    const used = new Set(Object.values(mapping).filter(Boolean));
    const label = extraFields.find((field) => field.key === key)?.label ?? "";
    const guess = guessMapping(
      table.headers.filter((header) => !used.has(header)),
      { [key]: [simplify(label)] } as Record<string, readonly string[]>,
    );
    return guess[key] ?? null;
  };

  function convert(): R[] {
    if (!table || !mapping) return [];
    const keys = Object.keys(fields) as F[];
    const extraColumns = extraFields.flatMap((field) => {
      const column = extraColumn(field.key);
      return column ? [[field.key, column] as const] : [];
    });
    return table.rows.flatMap((row) => {
      const values = Object.fromEntries(
        keys.map((key) => [key, mapping[key] ? (row[mapping[key]] ?? "") : ""]),
      ) as Record<F, string>;
      const extra = Object.fromEntries(
        extraColumns.map(([key, column]) => [key, row[column] ?? ""]),
      );
      const converted = toRow(values, extra);
      return converted ? [converted] : [];
    });
  }

  async function run() {
    const rows = convert();
    const total = { imported: 0, skipped: (table?.rows.length ?? 0) - rows.length, invalid: 0 };
    setError(null);
    setProgress({ done: 0, total: rows.length });
    try {
      const extraColumns = Object.fromEntries(
        extraFields.map((field) => [field.key, extraColumn(field.key)]),
      );
      const importId = await sha256(JSON.stringify([table, mapping, extraColumns]));
      let offset = 0;
      for (const batch of batches(rows, weigh)) {
        const result = await send(batch, importId, offset);
        offset += batch.length;
        total.imported += result.imported;
        total.skipped += result.skipped;
        total.invalid += result.invalid ?? 0;
        setProgress((current) => current && { ...current, done: current.done + batch.length });
      }
      setOutcome(total);
      if (total.imported > 0) onFinished(total.imported);
    } catch (err) {
      setError(
        err instanceof Error
          ? err
          : new Error(
              "The import didn’t finish. Run it again to bring in the rest. Rows already imported are skipped.",
            ),
      );
    }
    setProgress(null);
  }

  const options = [
    { value: "", label: "Not in file" },
    ...(table?.headers ?? []).map((header) => ({ value: header, label: header })),
  ];
  const running = progress !== null;

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,.json,text/csv,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void pick(file);
          e.target.value = "";
        }}
      />

      {!table && !outcome && (
        <button type="button" className="btn-ghost w-fit" onClick={() => input.current?.click()}>
          Choose a file
        </button>
      )}

      {table && mapping && !outcome && (
        <div className="flex flex-col gap-3 rounded-2xl bg-hover/60 p-3.5">
          <p className="text-[12px] text-muted">
            Found {table.rows.length.toLocaleString()} rows. Match each field to a column.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(fields) as F[]).map((key) => (
              <div key={key} className="flex flex-col gap-1.5">
                <span className="px-1 text-[11px] text-muted">
                  {labels[key]}
                  {key === required && " (required)"}
                </span>
                <Select
                  label={labels[key]}
                  value={mapping[key] ?? ""}
                  options={options}
                  disabled={running}
                  onChange={(value) => setMapping({ ...mapping, [key]: value || null })}
                />
              </div>
            ))}
          </div>
          {extraTitle}
          {extraFields.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {extraFields.map((field) => (
                <div key={field.key} className="flex flex-col gap-1.5">
                  <span className="px-1 text-[11px] text-muted">{field.label}</span>
                  <Select
                    label={field.label}
                    value={extraColumn(field.key) ?? ""}
                    options={options}
                    disabled={running}
                    onChange={(value) =>
                      setExtraMapping((current) => ({ ...current, [field.key]: value || null }))
                    }
                  />
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" className="btn-quiet" disabled={running} onClick={reset}>
              Cancel
            </button>
            <div className="flex-1" />
            <button
              type="button"
              className="btn-primary"
              disabled={running || !mapping[required]}
              onClick={run}
            >
              {running
                ? `Importing ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}…`
                : `Import ${noun}`}
            </button>
          </div>
        </div>
      )}

      {outcome && (
        <div className="flex items-center gap-2 rounded-2xl bg-accent-soft px-3.5 py-3">
          <p className="flex-1 text-[13px]">
            Imported {outcome.imported.toLocaleString()} {noun}
            {outcome.skipped > 0 && `, skipped ${outcome.skipped.toLocaleString()}`}.
            {outcome.invalid ? ` ${invalidNote(outcome.invalid)}` : null}
          </p>
          <button type="button" className="btn-quiet" onClick={reset}>
            Done
          </button>
        </div>
      )}
      <ErrorText error={error} />
    </div>
  );
}
