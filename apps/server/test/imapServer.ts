import net from "node:net";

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
}): Promise<FakeImap> {
  const commands: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let pending: { tag: string; parts: string[]; need: number } | null = null;
    let selected = false;
    let authed = false;
    const send = (line: string) => socket.write(`${line}\r\n`);
    send("* OK fake IMAP ready");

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
      if (!authed) return send(`${tag} BAD log in first`);
      if (upper.startsWith("SELECT")) {
        selected = true;
        send(`* ${options.messages.length} EXISTS`);
        send("* OK [UIDVALIDITY 42] ok");
        return send(`${tag} OK [READ-WRITE] selected`);
      }
      if (!selected) return send(`${tag} BAD select first`);
      if (upper === "UID SEARCH UNSEEN") {
        const ids = options.messages.filter((m) => !m.seen).map((m) => m.uid);
        send(`* SEARCH${ids.map((id) => ` ${id}`).join("")}`);
        return send(`${tag} OK search done`);
      }
      const fetch = /^UID FETCH (\d+) \(BODY\.PEEK\[\]<0\.(\d+)>\)$/i.exec(text);
      if (fetch) {
        const message = options.messages.find((m) => m.uid === Number(fetch[1]));
        if (message) {
          const bytes = Buffer.from(message.raw, "utf8").subarray(0, Number(fetch[2]));
          socket.write(`* 1 FETCH (UID ${message.uid} BODY[]<0> {${bytes.length}}\r\n`);
          socket.write(bytes);
          socket.write(")\r\n");
        }
        return send(`${tag} OK fetch done`);
      }
      const store = /^UID STORE (\d+) \+FLAGS\.SILENT \(\\Seen\)$/i.exec(text);
      if (store) {
        const message = options.messages.find((m) => m.uid === Number(store[1]));
        if (message) message.seen = true;
        return send(`${tag} OK store done`);
      }
      return send(`${tag} BAD unknown command`);
    };

    socket.on("data", (chunk: Buffer) => {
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
    });
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const address = server.address() as net.AddressInfo;
  return {
    port: address.port,
    messages: options.messages,
    commands,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
