import { expect, test } from "bun:test";
import { pctText, remainText, sidebarItems, worstRemaining } from "../mods/status-quota/items.js";

const item = (label, remaining, extra = {}) => ({ label, remaining, ...extra });
const gemini = (...items) => ({ id: "agy-someone", items });

test("a Gemini sidebar row always shows 5h/7d/Argon, and only the first other window that is running low", () => {
  const p = gemini(
    item("5h", 100),
    item("7d", 100),
    item("Argon", 80),
    item("C/G 5h", 100), // full: left out
    item("Image models Daily", 40), // unknown group, low: shown
    item("C/G 7d", 10), // a second extra: left out to keep the row's width
  );
  expect(sidebarItems(p).map((i) => i.label)).toEqual(["5h", "7d", "Argon", "Image models Daily"]);
});

test("other providers show every item untouched", () => {
  const p = { id: "codex", items: [item("5h", 100), item("7d", 30)] };
  expect(sidebarItems(p)).toBe(p.items);
});

test("a disabled window reads 停用 and is not mistaken for 0%", () => {
  const off = item("5h", null, { disabled: true });
  expect(pctText(off)).toBe("停用");
  expect(remainText(off)).toBe("停用");
  expect(pctText(item("5h", 0))).toBe("0%");
  expect(remainText(item("5h", 7))).toBe("剩 7%");
});

test("a disabled window neither lowers the folded rail's percentage nor hides a real one", () => {
  const providers = [gemini(item("5h", null, { disabled: true }), item("7d", 55)), { id: "claude", items: [item("7d", 70)] }];
  expect(worstRemaining(providers)).toBe(55);
  expect(worstRemaining([gemini(item("5h", null, { disabled: true }))])).toBe(100);
});

test("an extra window that is disabled is not promoted into the sidebar row", () => {
  const p = gemini(item("5h", 50), item("C/G 5h", null, { disabled: true }));
  expect(sidebarItems(p).map((i) => i.label)).toEqual(["5h"]);
});
