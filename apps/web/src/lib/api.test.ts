import { afterEach, expect, test } from "bun:test";
import { isMaintenanceError, unwrap, uploadFile } from "./api";

const proxyPage = (status: number) =>
  new Response("<html><body><h1>502 Bad Gateway</h1></body></html>", {
    status,
    headers: { "Content-Type": "text/html" },
  });

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function failure(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof Error)) throw new Error("expected a failure");
  return error;
}

test("a proxy error page while the server restarts asks people to try again", async () => {
  const error = await failure(unwrap(Promise.resolve(proxyPage(502))));
  expect(error.message).toBe("The server isn't responding right now. Try again in a moment.");
  expect(error).toMatchObject({ status: 502 });
});

test("an error page with no body still explains itself", async () => {
  const error = await failure(unwrap(Promise.resolve(new Response(null, { status: 500 }))));
  expect(error.message).toBe(
    "Something went wrong on the server (error 500). Try again in a moment.",
  );
});

test("the server's own error message is still shown", async () => {
  const res = Response.json({ error: "Titles can't be empty.", code: "title" }, { status: 400 });
  const error = await failure(unwrap(Promise.resolve(res)));
  expect(error).toMatchObject({ message: "Titles can't be empty.", status: 400, code: "title" });
});

test("maintenance mode's answer keeps its code, so open pages switch to the maintenance screen", async () => {
  const res = Response.json(
    { error: "Maintenance mode is on. Try again later.", maintenance: true },
    { status: 503 },
  );
  const error = await failure(unwrap(Promise.resolve(res)));
  expect(error).toMatchObject({
    message: "Maintenance mode is on. Try again later.",
    status: 503,
    code: "maintenance",
  });
  expect(isMaintenanceError(error)).toBe(true);
});

test("a file the proxy refuses as too large says so", async () => {
  globalThis.fetch = (async () => proxyPage(413)) as unknown as typeof fetch;
  const error = await failure(uploadFile(new File(["x"], "photo.png", { type: "image/png" })));
  expect(error.message).toBe("That file is larger than this server accepts. Try a smaller one.");
});
