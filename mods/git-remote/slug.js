// A branch name as a folder name: slashes and other separators become dashes. Letters of any
// script stay (a Chinese branch name keeps its characters), so two different names do not
// collapse into one folder. A name with no letters or digits at all gets a hash of the
// original, so symbol-only branches do not share a folder. Same rule as Herdr's own worktree mod.
export function slug(branch) {
  const normalized = branch.normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
