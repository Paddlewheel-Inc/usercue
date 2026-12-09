import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "./env";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function readKey(file: string): Buffer {
  const text = readFileSync(file, "utf8").trim();
  if (!/^[0-9a-f]{64}$/i.test(text)) {
    throw new Error("Invalid encryption key in DATA_DIR/.secret. Restore the key from backup.");
  }
  return Buffer.from(text, "hex");
}

function loadKey(): Buffer {
  if (env.secretKey) {
    return keyFromText(env.secretKey);
  }
  const file = join(env.dataDir, ".secret");
  try {
    return readKey(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  mkdirSync(env.dataDir, { recursive: true, mode: 0o700 });
  const key = randomBytes(32);
  const temporary = join(env.dataDir, `.secret-${randomBytes(16).toString("hex")}.tmp`);
  writeFileSync(temporary, key.toString("hex"), { flag: "wx", mode: 0o600 });
  try {
    // Publish a complete key. A second worker starting here must use the same one.
    linkSync(temporary, file);
    return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return readKey(file);
  } finally {
    unlinkSync(temporary);
  }
}

const key = loadKey();

export const keySource = (): "SECRET_KEY" | "DATA_DIR/.secret" =>
  env.secretKey ? "SECRET_KEY" : "DATA_DIR/.secret";

export const currentKey = () => key;

export function keyFromText(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}

export function hashSecret(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export const sessionKey = (token: string) => `sha256:${hashSecret(token)}`;

export function encryptSecret(value: string): string {
  return encryptWith(key, value);
}

export function encryptWith(key: Buffer, value: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64url");
}

export class SecretKeyError extends Error {
  constructor() {
    super(
      "Could not read a saved secret. SECRET_KEY or DATA_DIR/.secret has changed since it was saved. Restore the old key, or save the secret again in Settings.",
    );
    this.name = "SecretKeyError";
  }
}

export function decryptSecret(payload: string): string {
  return decryptWith(key, payload);
}

export function decryptWith(key: Buffer, payload: string): string {
  const buf = Buffer.from(payload, "base64url");
  const header = IV_BYTES + TAG_BYTES;
  if (buf.length < header) throw new Error("Incomplete encrypted secret");
  const iv = buf.subarray(0, IV_BYTES);
  const tag = buf.subarray(IV_BYTES, header);
  const enc = buf.subarray(header);
  const decipher = createDecipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretKeyError();
  }
}

export function deriveSecret(label: string): string {
  return createHmac("sha256", key).update(`derive:${label}`).digest("hex");
}

export function signPayload(value: string): string {
  const sig = createHmac("sha256", key).update(value).digest("base64url");
  return `${value}.${sig}`;
}

export function verifyPayload(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const value = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = createHmac("sha256", key).update(value).digest("base64url");
  if (sig.length !== expected.length) return null;
  let diff = 0;
  for (let n = 0; n < sig.length; n++) diff |= sig.charCodeAt(n) ^ expected.charCodeAt(n);
  return diff === 0 ? value : null;
}
