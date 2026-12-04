import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HELPER = join(import.meta.dir, "..", "mods", "worktree-plus", "wt-helper.py");
const sh = (cwd, ...cmd) => {
  const r = Bun.spawnSync(cmd, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr}`);
  return r.stdout.toString().trim();
};

// A scratch repo with one linked worktree; HOME is scratch too, so the helper's own state files stay out of the way.
function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wt-rm-")));
  const repo = join(home, "repo");
  sh(home, "git", "init", "-q", "-b", "main", repo);
  sh(repo, "git", "-c", "user.email=a@b", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
  const wt = join(home, "wt-feature");
  sh(repo, "git", "worktree", "add", "-q", "-b", "feature", wt);
  return { home, repo, wt };
}
const remove = (home, wt) => {
  const r = Bun.spawnSync(["python3", HELPER, "remove-wt", wt], { env: { ...process.env, HOME: home, PYTHONDONTWRITEBYTECODE: "1" } });
  return JSON.parse(r.stdout.toString());
};

test("removing a linked worktree deletes its folder", () => {
  const { home, wt } = fixture();
  expect(remove(home, wt)).toEqual({ ok: true });
  expect(existsSync(wt)).toBe(false);
});

test("a locked worktree reports git's own reason instead of crashing the helper", () => {
  const { home, repo, wt } = fixture();
  sh(repo, "git", "worktree", "lock", "--reason", "on a usb stick", wt);
  const res = remove(home, wt);
  expect(res.ok).toBe(false);
  expect(res.error).toMatch(/locked/i);
  expect(existsSync(wt)).toBe(true);
});
