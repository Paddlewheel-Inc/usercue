import { runAdmin } from "./admin";
import { initDb } from "./db";

let piped: string[] | null = null;

async function pipedLine() {
  piped ??= (await Bun.stdin.text()).split(/\r?\n/);
  return piped.shift() ?? "";
}

function hiddenLine(prompt: string): Promise<string> {
  const input = process.stdin;
  process.stdout.write(prompt);
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve) => {
    let value = "";
    const finish = (result: string | null) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (result === null) process.exit(130);
      resolve(result);
    };
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") return finish(value);
        if (char === "\u0003" || char === "\u0004") return finish(null);
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    input.on("data", onData);
  });
}

const args = process.argv.slice(2);
if (!["help", "--help", "-h", undefined].includes(args[0])) await initDb();
const code = await runAdmin(args, {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  secret: (prompt) => (process.stdin.isTTY ? hiddenLine(prompt) : pipedLine()),
});
process.exit(code);
