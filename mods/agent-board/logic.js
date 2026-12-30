// Pure pieces of the agent board: who sits where, what each character looks like, grid moves, text shaping, what a
// session did with an issue or PR, and the GitHub lookup that names them.

/** Agents in seat order: by Space, then by terminal. A seat doesn't move when its agent's state changes, so a
 *  character is found where it was last time. */
export function seats(list) {
  return [...(list ?? [])].sort((x, y) => (x.space_name ?? "").localeCompare(y.space_name ?? "")
    || x.address.localeCompare(y.address, undefined, { numeric: true }));
}

// A character is a number: hair style, hair color and shirt (what tells two apart at a glance), then skin, what it
// wears on its head and what stands on its desk.
const STYLES = 6, HAIRS = 6, SHIRTS = 6, SKINS = 4, EXTRAS = 5, ITEMS = 4;
const DISTINCT = STYLES * HAIRS * SHIRTS;
const LOOKS = DISTINCT * SKINS * EXTRAS * ITEMS;

/** The traits of character `n`, each an index into the board's lists. `extra`: glasses, a bow, a straw hat, or (3, 4)
 *  nothing; `item` on the desk: a mug, a plant, books or a little sprout. */
export function look(n) {
  return {
    style: n % STYLES,
    hair: Math.floor(n / STYLES) % HAIRS,
    shirt: Math.floor(n / (STYLES * HAIRS)) % SHIRTS,
    skin: Math.floor(n / DISTINCT) % SKINS,
    extra: Math.floor(n / (DISTINCT * SKINS)) % EXTRAS,
    item: Math.floor(n / (DISTINCT * SKINS * EXTRAS)) % ITEMS,
  };
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A character per agent: Map address → number. Chosen from the address, so an agent looks the same every time the
 *  board opens; one already in `prev` keeps its character, and no two share hair style, hair color and shirt. */
export function assign(prev, addresses) {
  const out = new Map(), used = new Set();
  for (const a of addresses) {
    if (!prev?.has(a)) continue;
    out.set(a, prev.get(a));
    used.add(prev.get(a) % DISTINCT);
  }
  for (const a of addresses) {
    if (out.has(a)) continue;
    let n = hash(a) % LOOKS;
    for (let i = 1; used.has(n % DISTINCT) && used.size < DISTINCT; i++) n = hash(`${a}#${i}`) % LOOKS;
    out.set(a, n);
    used.add(n % DISTINCT);
  }
  return out;
}

export const SEAT_W = 176, SEAT_H = 204, SEAT_GAP = 10; // a seat at scale 1
const SEAT_MAX = 2.5;

/** How `n` seats fill a floor of `w` × `h`: {cols, scale}, the arrangement that draws them largest (up to 2.5×); of
 *  equals the one with the fewest empty places in its last row, then the widest. When they don't all fit at scale 1
 *  they stay that size and the floor scrolls. */
export function layout(n, w, h) {
  let best = { cols: 1, scale: 0, empty: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const scale = Math.min(SEAT_MAX, (w - (cols - 1) * SEAT_GAP) / (cols * SEAT_W), (h - (rows - 1) * SEAT_GAP) / (rows * SEAT_H));
    const empty = rows * cols - n;
    if (scale > best.scale + 1e-9 || (scale > best.scale - 1e-9 && empty <= best.empty)) best = { cols, scale, empty };
  }
  return best.scale >= 1 ? { cols: best.cols, scale: best.scale }
    : { cols: Math.max(1, Math.floor((w + SEAT_GAP) / (SEAT_W + SEAT_GAP))), scale: 1 };
}

/** How tall the lounge under the desks is drawn in a room `w` wide with `spare` height below the last row: what is
 *  spare up to 280, less in a narrow room (its furniture is 5.8 times as wide as tall); 0 when under 80 would fit. */
export function loungeHeight(w, spare) {
  const h = Math.floor(Math.min(280, spare - 12, w / 5.8));
  return h >= 80 ? h : 0;
}

/** The seat a direction key moves to in a grid of `cols` columns. It stays put at an edge; going down from above a
 *  short last row lands on the last seat. -1 when there are no seats. */
export function move(index, dir, cols, count) {
  if (count <= 0) return -1;
  const i = Math.min(Math.max(index, 0), count - 1);
  const next = { left: i - 1, right: i + 1, up: i - cols, down: i + cols }[dir];
  if (next == null || next < 0) return i;
  if (next < count) return next;
  return dir === "down" && Math.floor(i / cols) < Math.floor((count - 1) / cols) ? count - 1 : i;
}

/** A title without what the agent puts before it: omp's "π", a status glyph or spinner, an icon and the separators. */
export const clean = (s) => (s ?? "").replace(/^(?:π\s*)?[^\p{L}\p{N}]+/u, "").trim();

export const oneLine = (s) => (s ?? "").replace(/\s+/g, " ").trim();

/** The first paragraph of a reply as one plain line: its gist. */
export const lead = (s) => oneLine(((s ?? "").split(/\n\s*\n/).find((p) => p.trim()) ?? "")
  .replace(/\*\*|__|`/g, "").replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, ""));

/** A message as plain lines for a chat bubble: no blank lines or Markdown marks, a table row as "a · b · c" without
 *  its rule line, at most `max` lines and then "…". */
export function paras(s, max = 12) {
  const all = (s ?? "").split("\n")
    .filter((l) => !/^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/.test(l))
    .map((l) => l.replace(/\*\*|__|`/g, "").replace(/^\s*#+\s+/, "").trim())
    .map((l) => (/^\|.*\|$/.test(l) ? l.slice(1, -1).split("|").map((c) => c.trim()).filter(Boolean).join(" · ") : l))
    .filter(Boolean);
  return all.length > max ? [...all.slice(0, max), "…"] : all;
}

export const home = (p) => (p ?? "").replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, "~");

/** "<1m", "12m", "3h", "2d" for a length of time in ms. */
export function span(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** "owner/repo" from a GitHub remote URL, else null. */
export const slugOf = (url) => /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/.exec(url ?? "")?.[1] ?? null;

// The state a session's own action leaves an issue or PR in, and how the card says who did it.
const AFTER = { create: "open", reopen: "open", ready: "open", close: "closed", merge: "merged" };
const DID = { create: "這裡開的", reopen: "這裡重開", ready: "這裡轉 Ready", close: "這裡關閉", merge: "這裡合併" };

/** One issue or PR as a card line. `ref`: what the session log gave ({n, kind, act, repo}); `repo`: the session's
 *  repo for a bare number; `cache`: GitHub's answers by "owner/repo#n". GitHub's state wins over the session's own
 *  action: someone else may have merged or closed it since. */
export function refView(ref, repo, cache) {
  const where = ref.repo ?? repo ?? null;
  const hit = where ? cache?.[`${where}#${ref.n}`] : null;
  const known = hit && !hit.missing ? hit : null;
  const kind = known?.kind ?? ref.kind ?? null;
  return {
    n: ref.n,
    kind,
    title: known?.title ?? null,
    state: known?.state ?? AFTER[ref.act] ?? null,
    did: DID[ref.act] ?? null,
    missing: Boolean(hit?.missing),
    url: where ? `https://github.com/${where}/${kind === "pr" ? "pull" : "issues"}/${ref.n}` : null,
  };
}

const SLUG = /^[\w.-]+\/[\w.-]+$/;
export const FRESH_MS = 10 * 60000; // an open one may have been merged or closed since
export const SETTLED_MS = 6 * 3600000; // merged, closed or not there: rarely changes
const PER_QUERY = 40;

/** What to ask GitHub now: [{key, on, cwd, repo, numbers}] per machine and repo, 40 numbers to a query.
 *  `cards`: [{on, cwd, repo, refs}] per agent. A ref answered recently is skipped, and each is asked once even when
 *  agents on several machines name it. */
export function wanted(cards, cache, now) {
  const groups = new Map();
  const asked = new Set();
  for (const c of cards ?? []) {
    for (const r of c.refs ?? []) {
      const repo = r.repo ?? c.repo;
      if (!repo || !SLUG.test(repo) || !Number.isInteger(r.n)) continue;
      const id = `${repo}#${r.n}`;
      const hit = cache?.[id];
      if (asked.has(id) || (hit && now - hit.at < (hit.state === "open" ? FRESH_MS : SETTLED_MS))) continue;
      let part = 0;
      const keyOf = () => `${c.on ?? ""}\u0000${repo}\u0000${part}`;
      while ((groups.get(keyOf())?.numbers.length ?? 0) >= PER_QUERY) part++;
      const key = keyOf();
      const g = groups.get(key) ?? { key, on: c.on ?? null, cwd: c.cwd ?? null, repo, numbers: [] };
      g.numbers.push(r.n);
      asked.add(id);
      groups.set(key, g);
    }
  }
  return [...groups.values()];
}

/** One GraphQL query for several numbers of a repo, each an issue or a PR. */
export function refsQuery(repo, numbers) {
  const [owner, name] = repo.split("/");
  const each = "__typename ... on Issue { title state } ... on PullRequest { title state }";
  return `query { repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${numbers.map((n) => `n${n}: issueOrPullRequest(number: ${n}) { ${each} }`).join(" ")} } }`;
}

/** gh's reply to refsQuery → cache entries by "owner/repo#n". A number that is neither an issue nor a PR is kept as
 *  missing, so it isn't asked again soon. null when there is no answer (no gh, not logged in, no access to the repo). */
export function parseRefs(text, repo, numbers, now) {
  let data;
  try { data = JSON.parse(text)?.data?.repository; } catch { return null; }
  if (!data) return null;
  const out = {};
  for (const n of numbers) {
    const x = data[`n${n}`];
    out[`${repo}#${n}`] = x
      ? { title: x.title ?? "", state: (x.state ?? "").toLowerCase(), kind: x.__typename === "PullRequest" ? "pr" : "issue", at: now }
      : { missing: true, at: now };
  }
  return out;
}

/** The cache without answers older than two weeks, and at most `max` of the newest. */
export function prune(cache, now, max = 800) {
  const fresh = Object.entries(cache ?? {}).filter(([, v]) => now - (v?.at ?? 0) < 14 * 86400000);
  fresh.sort((x, y) => y[1].at - x[1].at);
  return Object.fromEntries(fresh.slice(0, max));
}
