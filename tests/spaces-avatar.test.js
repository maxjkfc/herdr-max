import { expect, test } from "bun:test";
import { plainName, spaceAvatar } from "../mods/spaces-plus/avatar.js";
import { repoName } from "../mods/spaces-plus/repo.js";

test("an avatar is the first letter upper-cased, or the whole leading emoji", () => {
  expect(spaceAvatar("api")).toBe("A");
  expect(spaceAvatar("修復")).toBe("修");
  expect(spaceAvatar("🔴 login")).toBe("🔴");
  expect(spaceAvatar("❤️ deploy")).toBe("❤️");
  expect(spaceAvatar("👨‍👩‍👧 family")).toBe("👨‍👩‍👧"); // a joined sequence stays whole, not its first person
  expect(spaceAvatar("")).toBe("?");
});

test("a name is compared without its leading emoji", () => {
  expect(plainName("🔴 Login")).toBe("login");
  expect(plainName("Login")).toBe("login");
});

test("a repo's name comes from its git folder, including a bare repo hidden beside its worktrees", () => {
  expect(repoName("/code/r/.git")).toBe("r");
  expect(repoName("/store/r.git")).toBe("r");
  expect(repoName("/code/proj/.bare")).toBe("proj");
  expect(repoName("/code/proj/.bare/")).toBe("proj");
});
