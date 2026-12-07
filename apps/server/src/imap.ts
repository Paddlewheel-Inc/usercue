import net from "node:net";
import tls from "node:tls";
import { hybridIntegrations, nodeHybridTls } from "./transport";

export const IMAP_SECURITY = ["tls", "starttls", "none"] as const;
export type ImapSecurity = (typeof IMAP_SECURITY)[number];

export interface ImapOptions {
  host: string;
  port: number;
  security: ImapSecurity;
  user: string;
  pass: string;
  timeoutMs?: number;
}

export class ImapError extends Error {}

type Part = string | { literal: Buffer };

interface Untagged {
  line: string;
  literals: Buffer[];
}

const MAX_LINE = 64 * 1024;
const MAX_LITERAL = 4 * 1024 * 1024;

export function isLoopbackHost(host: string): boolean {
  const value = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return value === "localhost" || value === "::1" || /^127\.\d+\.\d+\.\d+$/.test(value);
}

export function quoteImap(value: string): Part {
  if (/^[\x20-\x7e]*$/.test(value)) return `"${value.replace(/[\\"]/g, "\\$&")}"`;
  return { literal: Buffer.from(value, "utf8") };
}

export class ImapClient {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private buffer = Buffer.alloc(0);
  private waiting: (() => void) | null = null;
  private failure: Error | null = null;
  private counter = 0;

  constructor(private options: ImapOptions) {}

  async connect(): Promise<void> {
    const { host, port, security } = this.options;
    if (hybridIntegrations && security === "none") {
      throw new ImapError("Hybrid-only integrations require an encrypted IMAP connection");
    }
    if (security === "none" && !isLoopbackHost(host)) {
      throw new ImapError("Unencrypted IMAP is only allowed for a server on this machine");
    }
    const socket =
      security === "tls"
        ? tls.connect({
            host,
            port,
            servername: net.isIP(host) ? undefined : host,
            ...tlsOptions(),
          })
        : net.connect({ host, port });
    await this.attach(socket, security === "tls" ? "secureConnect" : "connect");
    const greeting = (await this.readLine()).toString("utf8");
    if (!/^\* (OK|PREAUTH)\b/i.test(greeting)) {
      throw new ImapError(`The mail server refused the connection: ${clean(greeting)}`);
    }
    if (security === "starttls") {
      await this.command(["STARTTLS"]);
      const plain = this.socket!;
      plain.removeAllListeners("data");
      const secure = tls.connect({
        socket: plain,
        servername: net.isIP(host) ? undefined : host,
        ...tlsOptions(),
      });
      this.buffer = Buffer.alloc(0);
      await this.attach(secure, "secureConnect");
    }
    await this.command(["LOGIN ", quoteImap(this.options.user), " ", quoteImap(this.options.pass)]);
  }

  private attach(socket: net.Socket | tls.TLSSocket, ready: string): Promise<void> {
    this.socket = socket;
    socket.setTimeout(this.options.timeoutMs ?? 30_000);
    socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.wake();
    });
    socket.on("timeout", () =>
      this.fail(new ImapError("The mail server took too long to respond")),
    );
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new ImapError("The mail server closed the connection")));
    return new Promise((resolve, reject) => {
      socket.once(ready, () => resolve());
      socket.once("error", reject);
    });
  }

  private fail(error: Error) {
    if (!this.failure) this.failure = error;
    this.wake();
  }

  private wake() {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.();
  }

  private async more(): Promise<void> {
    if (this.failure) throw this.failure;
    await new Promise<void>((resolve) => {
      this.waiting = resolve;
    });
    if (this.failure && this.buffer.length === 0) throw this.failure;
  }

  private async readLine(): Promise<Buffer> {
    for (;;) {
      const end = this.buffer.indexOf("\r\n");
      if (end >= 0) {
        const line = this.buffer.subarray(0, end);
        this.buffer = this.buffer.subarray(end + 2);
        return line;
      }
      if (this.buffer.length > MAX_LINE)
        throw new ImapError("The mail server sent a line too long");
      await this.more();
    }
  }

  private async readBytes(size: number): Promise<Buffer> {
    if (size > MAX_LITERAL) throw new ImapError("The message is too large to read");
    while (this.buffer.length < size) await this.more();
    const bytes = this.buffer.subarray(0, size);
    this.buffer = this.buffer.subarray(size);
    return bytes;
  }

  private write(data: string | Buffer) {
    if (!this.socket || this.failure) throw this.failure ?? new ImapError("Not connected");
    this.socket.write(data);
  }

  async command(parts: Part[]): Promise<Untagged[]> {
    const tag = `U${++this.counter}`;
    const untagged: Untagged[] = [];
    let pending = `${tag} `;
    for (const part of parts) {
      if (typeof part === "string") {
        pending += part;
        continue;
      }
      this.write(`${pending}{${part.literal.length}}\r\n`);
      pending = "";
      for (;;) {
        const line = (await this.readLine()).toString("utf8");
        if (line.startsWith("+")) break;
        if (line.startsWith(`${tag} `)) {
          throw new ImapError(`The mail server refused the command: ${clean(line)}`);
        }
        untagged.push({ line, literals: [] });
      }
      this.write(part.literal);
    }
    this.write(`${pending}\r\n`);

    for (;;) {
      let line = (await this.readLine()).toString("utf8");
      const literals: Buffer[] = [];
      let size = /\{(\d+)\}$/.exec(line);
      while (size) {
        literals.push(await this.readBytes(Number(size[1])));
        const rest = (await this.readLine()).toString("utf8");
        line = `${line}\u0000${rest}`;
        size = /\{(\d+)\}$/.exec(rest);
      }
      if (line.startsWith(`${tag} `)) {
        if (/^\S+ OK\b/i.test(line)) return untagged;
        throw new ImapError(`The mail server refused the command: ${clean(line)}`);
      }
      untagged.push({ line, literals });
    }
  }

  async select(folder: string): Promise<{ uidValidity: string }> {
    const lines = await this.command(["SELECT ", quoteImap(folder)]);
    const validity = lines
      .map((entry) => /\[UIDVALIDITY (\d+)\]/i.exec(entry.line)?.[1])
      .find(Boolean);
    return { uidValidity: validity ?? "0" };
  }

  async searchUnseen(): Promise<number[]> {
    const lines = await this.command(["UID SEARCH UNSEEN"]);
    const ids: number[] = [];
    for (const entry of lines) {
      const match = /^\* SEARCH\b(.*)$/i.exec(entry.line);
      if (!match?.[1]) continue;
      for (const value of match[1].trim().split(/\s+/)) {
        const id = Number(value);
        if (Number.isSafeInteger(id) && id > 0) ids.push(id);
      }
    }
    return ids.sort((a, b) => a - b);
  }

  async fetchMessage(uid: number, maxBytes: number): Promise<Buffer | null> {
    const lines = await this.command([`UID FETCH ${uid} (BODY.PEEK[]<0.${maxBytes}>)`]);
    for (const entry of lines) {
      if (/^\* \d+ FETCH\b/i.test(entry.line) && entry.literals[0]) return entry.literals[0];
    }
    return null;
  }

  async markSeen(uid: number): Promise<void> {
    await this.command([`UID STORE ${uid} +FLAGS.SILENT (\\Seen)`]);
  }

  async close(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    try {
      if (!this.failure) {
        await Promise.race([this.command(["LOGOUT"]), Bun.sleep(2000)]);
      }
    } catch {
    } finally {
      this.failure ??= new ImapError("Closed");
      socket.destroy();
      this.socket = null;
    }
  }
}

function tlsOptions() {
  return hybridIntegrations ? nodeHybridTls : { rejectUnauthorized: true };
}

function clean(line: string): string {
  return line.replace(/[\u0000-\u001f]+/g, " ").slice(0, 200);
}
