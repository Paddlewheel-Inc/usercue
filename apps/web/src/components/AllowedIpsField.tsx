export function ipLines(value: string) {
  return value
    .split(/[\s,]+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function AllowedIpsField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-[11px] text-muted">Allowed IP addresses</span>
      <textarea
        className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 font-mono text-[12px] leading-5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        rows={3}
        spellCheck={false}
        autoComplete="off"
        placeholder={"203.0.113.7\n10.0.0.0/8\n2001:db8::/32"}
      />
      <span className="px-1 text-[11px] text-faint">
        One address or CIDR range per line. Requests from anywhere else get a 403. Leave empty to
        allow any address.
      </span>
    </label>
  );
}
