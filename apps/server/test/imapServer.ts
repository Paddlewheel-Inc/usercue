import net from "node:net";
import tls from "node:tls";

export interface FakeMessage {
  uid: number;
  raw: string;
  seen?: boolean;
}

export interface FakeImap {
  port: number;
  messages: FakeMessage[];
  commands: string[];
  close: () => Promise<void>;
}

export async function startFakeImap(options: {
  user: string;
  pass: string;
  messages: FakeMessage[];
  port?: number;
  tls?: { mode: "tls" | "starttls"; options: tls.TlsOptions };
}): Promise<FakeImap> {
  const commands: string[] = [];
  const secure = options.tls ? tls.createSecureContext(options.tls.options) : null;
  const onConnection = (plain: net.Socket) => {
    let socket: net.Socket = plain;
    let encrypted = options.tls?.mode === "tls";
    let buffer = Buffer.alloc(0);
    let pending: { tag: string; parts: string[]; need: number } | null = null;
    let selected = false;
    let authed = false;
    const capabilities = () =>
      `CAPABILITY IMAP4rev1${options.tls?.mode === "starttls" && !encrypted ? " STARTTLS" : ""}`;
    const send = (line: string) => socket.write(`${line}\r\n`);
    send(`* OK [${capabilities()}] fake IMAP ready`);

    const handle = (tag: string, text: string) => {
      commands.push(text.replace(/LOGIN .*/i, "LOGIN ***"));
      const upper = text.toUpperCase();
      if (upper.startsWith("LOGIN")) {
        const values = [...text.matchAll(/"((?:[^"\\]|\\.)*)"|\u0000([^\u0000]*)\u0000/g)].map(
          (match) => (match[1] ?? match[2] ?? "").replace(/\\(.)/g, "$1"),
        );
        if (values[0] === options.user && values[1] === options.pass) {
          authed = true;
          return send(`${tag} OK logged in`);
        }
        return send(`${tag} NO [AUTHENTICATIONFAILED] invalid credentials`);
      }
      if (upper === "LOGOUT") {
        send("* BYE");
        send(`${tag} OK bye`);
        return socket.end();
      }
      if (upper === "STARTTLS" && secure && !encrypted) {
        send(`${tag} OK begin TLS`);
        socket.removeListener("data", onData);
        buffer = Buffer.alloc(0);
        encrypted = true;
        socket = new tls.TLSSocket(plain, { isServer: true, secureContext: secure });
        socket.on("data", onData);
        socket.on("error", () => undefined);
        return;
      }
      if (upper === "CAPABILITY") {
        send(`* ${capabilities()}`);
        return send(`${tag} OK capability done`);
      }
      if (upper === "NOOP") return send(`${tag} OK noop done`);
      if (!authed) return send(`${tag} BAD log in first`);
      const list = /^(LIST|LSUB) "" (.*)$/i.exec(text);
      if (list) {
        const kind = list[1]!.toUpperCase();
        if (list[2] === '""') send(`* ${kind} (\\Noselect) "/" ""`);
        else if (/^"?(INBOX|\*|%)"?$/i.test(list[2]!))
          send(`* ${kind} (\\HasNoChildren) "/" INBOX`);
        return send(`${tag} OK list done`);
      }
      if (upper.startsWith("SELECT") || upper.startsWith("EXAMINE")) {
        selected = true;
        const next = Math.max(0, ...options.messages.map((m) => m.uid)) + 1;
        send("* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)");
        send("* OK [PERMANENTFLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)] ok");
        send(`* ${options.messages.length} EXISTS`);
        send("* 0 RECENT");
        send("* OK [UIDVALIDITY 42] ok");
        send(`* OK [UIDNEXT ${next}] ok`);
        return send(`${tag} OK [READ-WRITE] selected`);
      }
      if (!selected) return send(`${tag} BAD select first`);
      if (/^UID SEARCH (UNSEEN|NOT SEEN)$/i.test(text)) {
        const ids = options.messages.filter((m) => !m.seen).map((m) => m.uid);
        send(`* SEARCH${ids.map((id) => ` ${id}`).join("")}`);
        return send(`${tag} OK search done`);
      }
      const fetch = /^UID FETCH (\d+) \((?:UID )?BODY\.PEEK\[\]<0\.(\d+)>(?: UID)?\)$/i.exec(text);
      if (fetch) {
        const index = options.messages.findIndex((m) => m.uid === Number(fetch[1]));
        const message = options.messages[index];
        if (message) {
          const bytes = Buffer.from(message.raw, "utf8").subarray(0, Number(fetch[2]));
          socket.write(`* ${index + 1} FETCH (UID ${message.uid} BODY[]<0> {${bytes.length}}\r\n`);
          socket.write(bytes);
          socket.write(")\r\n");
        }
        return send(`${tag} OK fetch done`);
      }
      const store = /^UID STORE (\d+) \+FLAGS(\.SILENT)? \(\\Seen\)$/i.exec(text);
      if (store) {
        const index = options.messages.findIndex((m) => m.uid === Number(store[1]));
        const message = options.messages[index];
        if (message) {
          message.seen = true;
          if (!store[2]) send(`* ${index + 1} FETCH (UID ${message.uid} FLAGS (\\Seen))`);
        }
        return send(`${tag} OK store done`);
      }
      if (upper === "CLOSE" || upper === "UNSELECT") {
        selected = false;
        return send(`${tag} OK closed`);
      }
      return send(`${tag} BAD unknown command`);
    };

    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (pending && pending.need > 0) {
          if (buffer.length < pending.need) return;
          pending.parts.push(`\u0000${buffer.subarray(0, pending.need).toString("utf8")}\u0000`);
          buffer = buffer.subarray(pending.need);
          pending.need = 0;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.subarray(0, end).toString("utf8");
        buffer = buffer.subarray(end + 2);
        const literal = /\{(\d+)\}$/.exec(line);
        if (!pending) {
          const space = line.indexOf(" ");
          pending = { tag: line.slice(0, space), parts: [line.slice(space + 1)], need: 0 };
        } else {
          pending.parts.push(line);
        }
        if (literal) {
          const last = pending.parts.length - 1;
          pending.parts[last] = pending.parts[last]!.replace(/\{\d+\}$/, "");
          pending.need = Number(literal[1]);
          send("+ go ahead");
          continue;
        }
        const { tag, parts } = pending;
        pending = null;
        handle(tag, parts.join(""));
      }
    };
    socket.on("data", onData);
    socket.on("error", () => undefined);
  };
  const server =
    options.tls?.mode === "tls"
      ? tls.createServer(options.tls.options, onConnection)
      : net.createServer(onConnection);
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const address = server.address() as net.AddressInfo;
  return {
    port: address.port,
    messages: options.messages,
    commands,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
