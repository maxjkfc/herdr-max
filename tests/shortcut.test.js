import { expect, test } from "bun:test";
import { formatShortcut } from "../mods/workspace-status-plus/shortcut.js";

test("a macOS binding reads with symbols, modifiers first", () => {
  expect(formatShortcut("cmd-shift-p", true)).toBe("⇧⌘P");
  expect(formatShortcut("escape", true)).toBe("Esc");
});

test("a binding that ends in the minus key keeps it", () => {
  expect(formatShortcut("cmd--", true)).toBe("⌘-");
});

test("other platforms spell the modifiers out; secondary is Ctrl there", () => {
  expect(formatShortcut("cmd-shift-p", false)).toBe("⇧ Super P");
  expect(formatShortcut("secondary-k", false)).toBe("Ctrl K");
});

test("a chord of two strokes lists both", () => {
  expect(formatShortcut("ctrl-a g", true)).toBe("⌃A, G");
});

test("no binding gives an empty label, so the hint falls back to plain text", () => {
  expect(formatShortcut(undefined, true)).toBe("");
});
