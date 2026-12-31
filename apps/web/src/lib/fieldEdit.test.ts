import { expect, test } from "bun:test";
import { blurFieldEdit, focusFieldEdit, newFieldEdit, syncFieldEdit } from "./fieldEdit";

test("a teammate's newer text replaces the field when nobody is editing it", () => {
  const draft = syncFieldEdit(newFieldEdit("Ship dark mode"), "Ship dark mode in May");
  expect(draft.text).toBe("Ship dark mode in May");
});

test("a teammate's newer text leaves the field alone while someone types in it", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Ship dark mode")), text: "Ship dark mode now" };
  expect(syncFieldEdit(typing, "Ship dark mode in May").text).toBe("Ship dark mode now");
});

test("leaving the field without typing saves nothing and shows the newest text", () => {
  const focused = focusFieldEdit(newFieldEdit("Ship dark mode"));
  const { draft, save } = blurFieldEdit(syncFieldEdit(focused, "Ship dark mode in May"));
  expect(save).toBeNull();
  expect(draft.text).toBe("Ship dark mode in May");
});

test("leaving the field after typing saves the trimmed text", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Ship dark mode")), text: "  Ship it  " };
  const { draft, save } = blurFieldEdit(syncFieldEdit(typing, "Ship dark mode in May"));
  expect(save).toBe("Ship it");
  expect(draft.text).toBe("Ship it");
});

test("typing then undoing back to the start saves nothing", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Ship dark mode")), text: "Ship dark mode " };
  expect(blurFieldEdit(typing).save).toBeNull();
});

test("coming back to a field with unsaved text still saves it", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Some notes")), text: "Some notes and more" };
  expect(blurFieldEdit(focusFieldEdit(typing)).save).toBe("Some notes and more");
});

test("emptying a required field puts the saved text back", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Ship dark mode")), text: "   " };
  const { draft, save } = blurFieldEdit(typing, true);
  expect(save).toBeNull();
  expect(draft.text).toBe("Ship dark mode");
});

test("emptying an optional field saves the empty text", () => {
  const typing = { ...focusFieldEdit(newFieldEdit("Some notes")), text: "" };
  expect(blurFieldEdit(typing).save).toBe("");
});
