import { afterAll, expect, mock, test } from "bun:test";

const workspace = { ...(await import("./workspace")) };
mock.module("./workspace", () => ({
  ...workspace,
  uploadLimits: async () => ({ imageBytes: 1_500_000, videoBytes: 32_000_000 }),
}));
afterAll(() => {
  mock.module("./workspace", () => workspace);
});
const { uploads } = await import("./routes/uploads");

test("refuses an upload larger than the limits before reading it", async () => {
  let read = 0;
  const body = new ReadableStream({
    pull(controller) {
      read += 1;
      if (read > 2048) controller.close();
      else controller.enqueue(new Uint8Array(1024));
    },
  });
  const response = await uploads.request("/", {
    method: "POST",
    headers: {
      "content-type": "multipart/form-data; boundary=x",
      "content-length": String(200_000_000),
    },
    body,
    duplex: "half",
  } as RequestInit);
  expect(response.status).toBe(413);
  expect(read).toBeLessThan(2);
});
