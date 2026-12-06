import { constants } from "node:crypto";

export function requireHybridExchange(setting: string): boolean {
  const mode = process.env[setting] || "auto";
  if (mode === "auto") return false;
  if (mode !== "hybrid-only") throw new Error(`${setting} must be auto or hybrid-only`);
  if (!Bun.semver.satisfies(Bun.version, ">=1.4.5")) {
    throw new Error(`${setting}=hybrid-only requires Bun 1.4.5 or later`);
  }
  return true;
}

export const hybridIntegrations = requireHybridExchange("INTEGRATION_TLS_KEY_EXCHANGE");
export const nodeHybridTls = {
  ecdhCurve: "X25519MLKEM768",
  minVersion: "TLSv1.3" as const,
  rejectUnauthorized: true,
};
// Bun's native fetch and SQL clients accept an OpenSSL protocol version number.
export const bunHybridTls = { ...nodeHybridTls, minVersion: constants.TLS1_3_VERSION };

export async function fetchIntegration(url: string | URL, init?: RequestInit): Promise<Response> {
  if (!hybridIntegrations) return fetch(url, init);
  if (new URL(url).protocol !== "https:") throw new Error("Hybrid-only integrations require HTTPS");
  return fetch(url, { ...init, redirect: "error", tls: bunHybridTls });
}
