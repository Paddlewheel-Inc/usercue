function csvCell(raw: string) {
  const value = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export const csvText = (rows: string[][]) =>
  rows.map((row) => row.map(csvCell).join(",")).join("\r\n");

export function downloadCsv(name: string, rows: string[][]) {
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csvText(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
