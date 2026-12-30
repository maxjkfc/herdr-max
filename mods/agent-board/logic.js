// Pure pieces of the agent board: who sits where, which character each agent is, grid moves, text shaping, what a
// session did with an issue or PR, and the GitHub lookup that names them.

/** Agents in seat order: by Space, then by terminal. A seat doesn't move when its agent's state changes, so a
 *  character is found where it was last time. */
export function seats(list) {
  return [...(list ?? [])].sort((x, y) => (x.space_name ?? "").localeCompare(y.space_name ?? "")
    || x.address.localeCompare(y.address, undefined, { numeric: true }));
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A character per agent: Map address → its place in a cast of `count`. Chosen from the address, so an agent is the
 *  same character every time the board opens; one already in `prev` keeps its character, and no two agents share
 *  one until the whole cast is taken. */
export function assign(prev, addresses, count) {
  const out = new Map(), used = new Set();
  for (const a of addresses) {
    if (!prev?.has(a)) continue;
    out.set(a, prev.get(a));
    used.add(prev.get(a));
  }
  for (const a of addresses) {
    if (out.has(a)) continue;
    let n = hash(a) % count;
    while (used.has(n) && used.size < count) n = (n + 1) % count;
    out.set(a, n);
    used.add(n);
  }
  return out;
}

export const SEAT_W = 176, SEAT_H = 284, SEAT_GAP = 10; // a seat at scale 1
const SEAT_MAX = 3.2;

/** How `n` seats fill a floor of `w` × `h`: {cols, scale}, the arrangement that draws them largest (up to 3.2×); of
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
 *  spare up to 380, less in a narrow room (its furniture is `wide` times as wide as tall); 0 when under 90 would fit. */
export function loungeHeight(w, spare, wide) {
  const h = Math.floor(Math.min(380, spare - 12, w / wide));
  return h >= 90 ? h : 0;
}

/** How `n` people off duty fit in a lounge space `w` × `h`: {size, perRow, shown}. Each is a picture `size` square
 *  with `label` of text under it, in a place 1.2 sizes wide. The largest size up to 250 that shows everyone in at
 *  most three rows; when even 64 doesn't, as many as fit at 64. */
export function restFit(n, w, h, label = 34) {
  if (n <= 0 || w <= 0) return { size: 0, perRow: 0, shown: 0 };
  let size = 0, perRow = 0;
  for (let rows = 1; rows <= 3; rows++) {
    const cols = Math.ceil(n / rows);
    const fits = Math.floor(Math.min(250, h / rows - label, w / cols / 1.2));
    if (fits > size) { size = fits; perRow = cols; }
  }
  if (size >= 64) return { size, perRow, shown: n };
  const rows = Math.max(1, Math.floor(h / (64 + label)));
  perRow = Math.max(1, Math.floor(w / (64 * 1.2)));
  return { size: 64, perRow, shown: Math.min(n, rows * perRow) };
}

const WALK_MIN = 56, WALK_MAX = 165; // a walker's picture, px
const PLATE = 26; // its name plate under it

/** How `n` people off duty walk a floor `w` × `h`: {shown, size, wide, lift, stretches}. Each is a picture `size`
 *  square over a name plate, in a place `wide` across, and strays up to `lift` px upward. They may pass in front of
 *  one another, so they are as large as the height allows until there are many; when even the smallest would
 *  crowd, only `shown` of them walk. stretches[i] is [from, to], the left edge of the i-th one's place at the two
 *  ends of its walk: its own share of the floor and half of each neighbor's. */
export function walkFit(n, w, h) {
  if (n <= 0 || w <= 0) return { shown: 0, size: 0, wide: 0, lift: 0, stretches: [] };
  const shown = Math.min(n, Math.max(1, Math.floor(w / (WALK_MIN * 0.7))));
  const size = Math.max(WALK_MIN, Math.min(WALK_MAX, Math.floor(w / (shown * 0.8)), Math.floor((h - PLATE) * 0.8)));
  const wide = Math.max(Math.round(size * 1.25), 104);
  const slot = w / shown, last = Math.max(0, w - wide);
  const stretches = Array.from({ length: shown }, (_, i) => {
    const from = Math.round(Math.min(last, Math.max(0, (i - 0.5) * slot)));
    return [from, Math.max(from, Math.round(Math.min(last, (i + 1.5) * slot - wide)))];
  });
  return { shown, size, wide, lift: Math.max(0, Math.min(30, h - size - PLATE - 16)), stretches };
}

/** The short tag for the tool an agent is using: its name and what it works on, a path as its file name. null
 *  without a tool. */
export function toolChip(tool, what, max = 30) {
  if (!tool) return null;
  const w = oneLine(what);
  if (!w) return tool;
  const text = `${tool} ${/^\S*\/\S*$/.test(w) ? w.split("/").pop() || w : w}`;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The place a direction key moves to among `desks` seats in `cols` columns followed by `rest` people in the
 *  lounge below them, counted on after the desks. Down from the last row of desks goes to the lounge and up from
 *  the lounge to the last desk; in the lounge left and right walk along it. -1 when there is nobody. */
export function step(index, dir, cols, desks, rest) {
  const count = desks + rest;
  if (count <= 0) return -1;
  const i = Math.min(Math.max(index, 0), count - 1);
  if (i < desks) {
    const lastRow = Math.floor(i / cols) === Math.floor((desks - 1) / cols);
    return dir === "down" && lastRow && rest > 0 ? desks : move(i, dir, cols, desks);
  }
  if (dir === "up") return desks > 0 ? desks - 1 : i;
  if (dir === "left") return Math.max(desks, i - 1);
  if (dir === "right") return Math.min(count - 1, i + 1);
  return i;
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

/** A message as plain lines for a chat bubble: no blank lines, Markdown marks or embedded pictures, a link as its
 *  text, a table row as "a · b · c" without its rule line, at most `max` lines and then "…". */
export function paras(s, max = 12) {
  const all = (s ?? "").split("\n")
    .filter((l) => !/^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/.test(l) && !/^\s*<(img|iframe)\b/.test(l))
    .map((l) => l.replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\(https?:[^)\s]+\)/g, "$1").replace(/^\s*#+\s+/, "").trim())
    .map((l) => (l.startsWith("|") ? l.split("|").map((c) => c.trim()).filter(Boolean).join(" · ") : l))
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
    act: ref.act ?? null,
    title: known?.title ?? null,
    state: known?.state ?? AFTER[ref.act] ?? null,
    did: DID[ref.act] ?? null,
    missing: Boolean(hit?.missing),
    url: where ? `https://github.com/${where}/${kind === "pr" ? "pull" : "issues"}/${ref.n}` : null,
  };
}

/** An instruction as one line to read: without the tag hc wraps a relayed message in. */
export const plainAsk = (s) => oneLine((s ?? "").replace(/<\/?hc\b[^>]*>/g, " "));

/** What an agent is on now, for the line under its character. A session's own title can't say: omp names a
 *  session once and renames it only when it re-plans (the tag before the colon never), so after a few topics the
 *  title is about an old one. Read from the session instead, the first that applies:
 *  - {kind: "ref", ref, text}: the newest issue or PR that is still open and is this session's business (it opened,
 *    reopened or readied it, or one of your last two instructions names it), by its GitHub title;
 *  - {kind: "ask", text}: your latest instruction with something to it (24 characters or more), else the longest
 *    of the last five when it is more than a word;
 *  - {kind: "title", text}: the session's title.
 *  `asks`: [{text}] oldest first; `views`: the session's issues and PRs as refView gives them, newest first. */
export function focus(asks, views, title) {
  const said = (asks ?? []).map((q) => plainAsk(q.text));
  const named = (n) => said.slice(-2).some((t) => new RegExp(`(?<![A-Za-z0-9_&/#])#${n}(?![A-Za-z0-9_])`).test(t));
  const ref = (views ?? []).find((r) => r.state === "open" && r.title && (AFTER[r.act] === "open" || named(r.n)));
  if (ref) return { kind: "ref", ref, text: ref.title };
  const five = said.slice(-5);
  const ask = [...five].reverse().find((t) => t.length >= 24) ?? five.reduce((best, t) => (t.length > best.length ? t : best), "");
  if (ask.length >= 6) return { kind: "ask", text: ask };
  return { kind: "title", text: title ?? "" };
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
