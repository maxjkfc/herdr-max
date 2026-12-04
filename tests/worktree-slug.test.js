import { expect, test } from "bun:test";
import { slug } from "../mods/worktree-plus/slug.js";

test("ASCII branches keep their old folder names", () => {
  expect(slug("feat/issue-12-login")).toBe("feat-issue-12-login");
  expect(slug("wt/20261204-224500")).toBe("wt-20261204-224500");
  expect(slug("release_1.2")).toBe("release_1.2");
});

test("a Chinese branch name keeps its characters instead of collapsing", () => {
  expect(slug("修復登入")).toBe("修復登入");
  expect(slug("feat/修復登入")).toBe("feat-修復登入");
  expect(slug("feat/修復登入")).not.toBe(slug("feat/修復註冊"));
});

test("a decomposed (NFD) name gets the same folder as its composed form", () => {
  expect(slug("café".normalize("NFD"))).toBe(slug("café".normalize("NFC")));
});

test("a symbol-only branch gets a stable hash folder, different per name, never empty", () => {
  const a = slug("🔥🔥"), b = slug("🚀");
  expect(a).toMatch(/^branch-[0-9a-f]{8}$/);
  expect(a).toBe(slug("🔥🔥"));
  expect(a).not.toBe(b);
});
