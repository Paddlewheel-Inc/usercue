import { afterEach, expect, mock, test } from "bun:test";
import { copyOrPrompt, copyText } from "./clipboard";

const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const prompt = mock((_message?: string, _value?: string) => null);

function stub(clipboard: Pick<Clipboard, "writeText"> | undefined) {
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  Object.defineProperty(globalThis, "window", { value: { prompt }, configurable: true });
}

afterEach(() => {
  if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(globalThis, "window");
  prompt.mockClear();
});

test("copies the text when the clipboard works", async () => {
  const writeText = mock(async (_text: string) => {});
  stub({ writeText });
  expect(await copyOrPrompt("https://example.com", "Copy this link")).toBe(true);
  expect(writeText).toHaveBeenCalledWith("https://example.com");
  expect(prompt).not.toHaveBeenCalled();
});

test("asks the person to copy by hand when the browser refuses", async () => {
  stub({ writeText: async () => Promise.reject(new Error("Not allowed")) });
  expect(await copyOrPrompt("abc", "Reset link")).toBe(false);
  expect(prompt).toHaveBeenCalledWith("Reset link", "abc");
});

test("asks the person to copy by hand on plain HTTP, where there is no clipboard", async () => {
  stub(undefined);
  expect(await copyOrPrompt("abc", "Reset link")).toBe(false);
  expect(prompt).toHaveBeenCalledWith("Reset link", "abc");
});

test("reports a failed copy on plain HTTP instead of throwing", async () => {
  stub(undefined);
  expect(await copyText("abc")).toBe(false);
  expect(prompt).not.toHaveBeenCalled();
});
