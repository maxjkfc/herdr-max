// Pure helpers for the quota rows (no gpui), so they can be tested.

// Always shown in the sidebar for a Gemini account; anything else only when it is
// running low (or is the first such), so the row keeps its width.
const CORE = ["5h", "7d", "Argon"];

// A window agy reports as Disabled has no percentage: `remaining` is null.
export const isNumber = (n) => typeof n === "number";
export const pctText = (it) => (isNumber(it.remaining) ? `${it.remaining}%` : "停用");
export const remainText = (it) => (isNumber(it.remaining) ? `剩 ${it.remaining}%` : "停用");

export function sidebarItems(provider) {
  const items = provider.items ?? [];
  if (!provider.id?.startsWith("agy")) return items;
  const out = items.filter((x) => CORE.includes(x.label));
  const extra = items.find((x) => !CORE.includes(x.label) && isNumber(x.remaining) && x.remaining < 100);
  if (extra) out.push(extra);
  return out;
}

// The folded rail shows the lowest remaining percentage; a disabled window has none.
export const worstRemaining = (providers) =>
  providers
    .flatMap((p) => p.items ?? [])
    .reduce((min, it) => (isNumber(it.remaining) && it.remaining < min ? it.remaining : min), 100);
