import { isIP } from "node:net";

export function fixedWindow(limit: number, seconds: number, capacity = 10_000) {
  const hits = new Map<string, { count: number; until: number }>();
  return (key: string, now = Date.now()) => {
    // All buckets have the same lifetime and stay in order of creation.
    for (const [old, bucket] of hits) {
      if (bucket.until > now) break;
      hits.delete(old);
    }
    const bucket = hits.get(key);
    if (bucket) {
      if (bucket.count >= limit) return false;
      bucket.count++;
    } else {
      if (hits.size >= capacity) return false;
      hits.set(key, { count: 1, until: now + seconds * 1000 });
    }
    return true;
  };
}

const normalize = (ip: string) => ip.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");

export function clientAddress(peer: string, forwarded: string, trusted: Set<string>) {
  let address = normalize(peer);
  if (!trusted.has(address)) return address;
  for (const item of forwarded.split(",").reverse()) {
    const ip = normalize(item.trim());
    if (!isIP(ip)) break;
    address = ip;
    if (!trusted.has(address)) break;
  }
  return address;
}

export const trustedProxies = new Set(
  (process.env.TRUSTED_PROXY_IPS ?? "")
    .split(",")
    .map((ip) => normalize(ip.trim()))
    .filter((ip) => isIP(ip)),
);
