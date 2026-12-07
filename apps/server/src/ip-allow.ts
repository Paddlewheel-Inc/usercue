import { BlockList, isIP } from "node:net";

export const IP_RULE_LIMIT = 50;

const normalize = (ip: string) => ip.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");

export function parseIpRule(input: string): string | null {
  const value = input.trim();
  if (!value || value.length > 64) return null;
  const [rawAddress, rawPrefix, extra] = value.split("/");
  if (extra !== undefined || !rawAddress) return null;
  const address = normalize(rawAddress);
  const family = isIP(address);
  if (!family) return null;
  if (rawPrefix === undefined) return address;
  if (!/^\d{1,3}$/.test(rawPrefix)) return null;
  const prefix = Number(rawPrefix);
  if (prefix > (family === 4 ? 32 : 128)) return null;
  return `${address}/${prefix}`;
}

export function parseIpRules(
  inputs: string[],
): { ok: true; rules: string[] } | { ok: false; invalid: string } {
  const rules: string[] = [];
  for (const input of inputs) {
    if (!input.trim()) continue;
    const rule = parseIpRule(input);
    if (!rule) return { ok: false, invalid: input.trim() };
    if (!rules.includes(rule)) rules.push(rule);
  }
  return { ok: true, rules };
}

export function readIpRules(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const rule = typeof item === "string" ? parseIpRule(item) : null;
      return rule ? [rule] : [];
    });
  } catch {
    return [];
  }
}

export function ipAllowed(ip: string | undefined, rules: string[]): boolean {
  if (!rules.length) return true;
  if (!ip) return false;
  const address = normalize(ip);
  const family = isIP(address);
  if (!family) return false;
  const list = new BlockList();
  for (const rule of rules) {
    const [base, prefix] = rule.split("/");
    if (!base) continue;
    const type = isIP(base) === 6 ? "ipv6" : "ipv4";
    if (prefix === undefined) list.addAddress(base, type);
    else list.addSubnet(base, Number(prefix), type);
  }
  return list.check(address, family === 6 ? "ipv6" : "ipv4");
}
