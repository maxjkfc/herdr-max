// Pure pieces of the agent board: card order, grid moves, text shaping, what a session did with an issue or PR,
// and the GitHub lookup that names them.

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

/** Needs you first, then finished, working, idle; within a state the one that changed most recently. */
export function order(list) {
  return [...(list ?? [])].sort((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0) || (y.seq ?? 0) - (x.seq ?? 0));
}

/** The card a direction key moves to in a grid of `cols` columns. It stays put at an edge; going down from above a
 *  short last row lands on the last card. -1 when there are no cards. */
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
