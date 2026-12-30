// Every agent on one screen, as an office: each agent is a character at a desk with what it is doing now above its
// head, and one that needs you raises its hand. A click opens what you and it said to each other, its tasks and the
// issues and PRs its session worked with. Opens as a dialog (Ctrl+A → B, or the board button in the Agents header).

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, exec, hc, props, run, settings, theme, window } from "herdr";
import { JQ_BOARD, JQ_STEP, SUMMARY, CTX_WARN, ago, alertsOf, ctxPct, fmtCost, kindOf, modelsFor } from "./probe.js";
import { SEAT_GAP, SEAT_W, assign, clean, home, layout, lead, look, move, oneLine, paras, parseRefs, prune, refView, refsQuery, seats, slugOf, span, wanted } from "./logic.js";

const POLL_MS = 10000;
const RETRY_MS = 5 * 60000; // a GitHub lookup that failed is not tried again sooner
const REFS_SHOWN = 10; // issue / PR lines in the conversation window; the rest are one line of numbers
const CTX_SHOW = 60;
const ICON = "mods/agent-info/icons";
const TEXT_MAX = 1.6; // a seat's text grows with it, up to this

// A character's own colors; its shirt comes from the theme.
const SKIN = ["#f4d2b5", "#e3b28a", "#c08a5f", "#8a5a3c"];
const HAIR = ["#23232b", "#4e3423", "#8c5a2b", "#d2a94f", "#a8432f", "#9a9aa6"];
const INK = "#1b1b22";
const FIG_W = 120, FIG_H = 102;

// sh -c LOOKUP sh <folder> <GraphQL query>: asks GitHub as the account the folder's nearest .envrc names with
// "gh auth token --user NAME" (git-remote's convention), else as gh's active one. Prints gh's JSON, or nothing.
const LOOKUP = String.raw`
cd "$1" 2>/dev/null || cd "$HOME" || exit 0
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
command -v gh >/dev/null 2>&1 || exit 0
d=$PWD; u=""
while [ -n "$d" ] && [ "$d" != / ]; do
  if [ -f "$d/.envrc" ]; then
    u=$(sed -n '/^[[:space:]]*#/!s/.*gh auth token --user[ =]\([A-Za-z0-9-]*\).*/\1/p' "$d/.envrc" | head -1)
    [ -n "$u" ] && break
  fi
  d=$(dirname "$d")
done
if [ -n "$u" ]; then T=$(gh auth token --user "$u" 2>/dev/null) && export GH_TOKEN=$T; fi
gh api graphql -f query="$2" 2>/dev/null
exit 0`;

const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);
const clock = (ms) => new Date(ms).toLocaleTimeString("zh-TW", { hour12: false });

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// Character `n` at its desk, drawn from boxes at scale `u`: it nods while working, raises a waving hand when it
// needs you, holds up a check when it has finished, and sleeps when idle. Its laptop carries the agent's icon.
function figure(t, a, n, u = 1) {
  const at = (x, y, w, h) => div().absolute().left(x * u).top(y * u).w(w * u).h(h * u);
  const box = (x, y, w, h, r, color) => at(x, y, w, h).rounded(r * u).bg(color);
  const dome = (x, y, w, h, color) => at(x, y, w, h).rounded_tl(14 * u).rounded_tr(14 * u).rounded_bl(4 * u).rounded_br(4 * u).bg(color);
  const k = look(n);
  const skin = SKIN[k.skin], hair = HAIR[k.hair];
  const shirts = [t.ansi1, t.ansi2, t.ansi3, t.ansi4, t.ansi5, t.ansi6];
  const shirt = shirts[k.shirt] ?? t.accent;
  const st = a.status;
  const behind = k.style === 1 ? [box(40, 20, 7, 32, 3, hair), box(73, 20, 7, 32, 3, hair)] : [];
  const top = [
    [dome(43, 14, 34, 14, hair)],
    [dome(43, 14, 34, 14, hair)],
    [box(47, 9, 7, 10, 3, hair), box(56.5, 7, 7, 12, 3, hair), box(66, 9, 7, 10, 3, hair), dome(43, 15, 34, 10, hair)],
    [box(53, 4, 14, 14, 7, hair), dome(43, 14, 34, 14, hair)],
    [dome(44, 16, 32, 7, hair), box(41, 12, 38, 5, 3, t.muted), box(38, 27, 8, 14, 3, t.muted), box(74, 27, 8, 14, 3, t.muted)],
    [dome(43, 12, 34, 13, shirts[(k.shirt + 3) % 6] ?? t.accent), box(38, 23, 44, 4, 2, shirts[(k.shirt + 3) % 6] ?? t.accent)],
  ][k.style];
  const eyes = st === "idle" ? [box(50, 34, 6, 1.5, 1, INK), box(64, 34, 6, 1.5, 1, INK)] : [box(51, 31, 4, 4, 2, INK), box(65, 31, 4, 4, 2, INK)];
  const glasses = k.glasses ? [
    at(47, 27, 12, 11).rounded(4 * u).border(1.5 * u).border_color(INK),
    at(61, 27, 12, 11).rounded(4 * u).border(1.5 * u).border_color(INK),
    box(58.5, 32, 3, 1.5, 0, INK),
  ] : [];
  const mouth = st === "blocked" ? box(57, 41, 6, 6, 3, INK)
    : st === "done" ? at(55, 41, 10, 5).rounded_bl(5 * u).rounded_br(5 * u).bg(INK)
    : box(57, 42, 6, 1.5, 1, INK);
  const head = at(0, 0, FIG_W, 60)
    .when(st === "working", (el) => el.loop("top", { from: 0, to: 2 * u, period: 900 }))
    .children([...behind, box(44, 18, 32, 32, 13, skin), ...top, ...eyes, ...glasses, mouth]);
  const pic = icon(a.program, 15 * u, st === "working" ? t.working : t.muted);

  return div().relative().flex_none().w(FIG_W * u).h(FIG_H * u).when(st === "idle", (el) => el.opacity(0.6))
    .child(box(62, 0, 5, 5, 2.5, t.raised))
    .child(box(59, 6, 3, 3, 1.5, t.raised))
    .child(at(0, 8, FIG_W, FIG_H - 8)
      .child(box(33, 30, 54, 52, 10, t.border))
      .when(st === "blocked", (el) => el.child(at(81, 14, 16, 48)
        .loop("top", { from: 14 * u, to: 8 * u, period: 600 })
        .child(box(3.5, 9, 9, 38, 4, shirt)).child(box(1.5, 0, 13, 13, 6.5, skin))))
      .child(at(36, 52, 48, 36).rounded_tl(14 * u).rounded_tr(14 * u).bg(shirt))
      .child(head)
      .child(at(38, 60, 44, 28).rounded(5 * u).bg(t.raised).border_1().border_color(st === "working" ? t.working : t.border)
        .flex().items_center().justify_center().when(Boolean(pic), (el) => el.child(pic)))
      .child(box(4, 86, 112, 6, 3, t.border))
      .when(st === "working", (el) => el.child(at(86, 22, 30, 16).text_size(14 * u).font_bold().text_color(t.working).frames(["·", "··", "···", ""], 350)))
      .when(st === "blocked", (el) => el.child(at(99, 0, 18, 18).rounded(9 * u).bg(t.blocked)
        .flex().items_center().justify_center().text_size(12 * u).font_bold().text_color(t.background).child("!")
        .loop("opacity", { from: 0.5, to: 1, period: 900 })))
      .when(st === "done", (el) => el.child(at(88, 8, 20, 20).rounded(10 * u).bg(t.done)
        .flex().items_center().justify_center().loop("top", { from: 8 * u, to: 4 * u, period: 1600 })
        .child(svg(`${ICON}/check.svg`).size(12 * u).text_color(t.background))))
      .when(st === "idle", (el) => el.child(at(84, 6, 34, 16).text_size(11 * u).font_semibold().text_color(t.muted).frames(["z", "zZ", "zZz", ""], 700))));
}

export default class AgentBoard extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.rows = new Map(); // address → its session as JQ_BOARD prints it
    this.live = new Map(); // address → { cwd, msg }: where the agent is and the step it reports now
    this.repos = new Map(); // address → the repo its bare issue numbers belong to
    this.remotes = new Map(); // "machine\0folder" → the repo of that folder's origin, or null
    this.models = new Map(); // machine → omp's model rates and context windows
    this.failed = new Map(); // lookup group → when it last failed
    this.looks = new Map(); // address → its character
    this.sel = null;
    this.talk = null; // the agent whose conversation is open
    this.at = 0;
    this.polling = false;
    this.looking = false;
    // GitHub's title and state per "owner/repo#n", kept across opens: a title doesn't change between two looks.
    try { this.refs = JSON.parse(localStorage.getItem("refs") ?? "{}"); } catch { this.refs = {}; }
    if (!this.refs || typeof this.refs !== "object" || Array.isArray(this.refs)) this.refs = {};
    cx.timer.after(40, () => this.handle.focus());
    if (checking()) return;
    this.poll(cx);
    cx.timer.every(POLL_MS, (cx) => { if (window()?.active) this.poll(cx); });
  }

  // Every agent's session in one run per machine, each reading only what its session added since the last run
  // (the saved summaries are shared with the Agents list and the Agent panel).
  poll(cx) {
    if (this.polling) return;
    const byMachine = new Map();
    for (const a of agents()) {
      const on = machineOf(a.address) ?? "";
      byMachine.set(on, [...(byMachine.get(on) ?? []), a]);
    }
    this.polling = true;
    cx.spawn(async (cx) => {
      const rows = new Map(), live = new Map();
      try {
        await Promise.all([...byMachine].map(async ([key, list]) => {
          const on = key || null;
          try {
            const lines = (await Promise.all(list.map(async (a) => {
              const got = await hc(["get", a.address, "--json"]);
              const term = got.code === 0 ? JSON.parse(got.stdout) : null;
              if (term) live.set(a.address, { cwd: term.foreground?.cwd ?? term.cwd ?? null, msg: term.status?.msg ?? null });
              const kind = kindOf(a);
              return kind && term?.foreground?.pid ? `${a.address} ${kind} ${term.foreground.pid}` : null;
            }))).filter(Boolean);
            if (!lines.length) return;
            const models = await modelsFor(this.models, exec, on);
            const r = await exec("sh", ["-c", SUMMARY, "sh", lines.join("\n"), JQ_STEP, JQ_BOARD, models], { on, timeout: 30000 });
            for (const l of r.stdout.split("\n")) {
              const x = l.trim() ? JSON.parse(l) : null;
              if (x?.a) rows.set(x.a, x);
            }
          } catch {
            // A machine out of reach keeps what it showed.
            for (const a of list) {
              if (!rows.has(a.address) && this.rows.has(a.address)) rows.set(a.address, this.rows.get(a.address));
              if (!live.has(a.address) && this.live.has(a.address)) live.set(a.address, this.live.get(a.address));
            }
          }
        }));
        this.rows = rows;
        this.live = live;
        this.at = Date.now();
      } finally {
        this.polling = false;
        cx.notify();
      }
      this.lookup(cx);
    });
  }

  // The repo of a folder's origin on its machine, asked once per folder.
  remote(on, cwd) {
    if (!cwd) return null;
    const key = `${on ?? ""}\u0000${cwd}`;
    if (!this.remotes.has(key)) {
      this.remotes.set(key, exec("git", ["-C", cwd, "remote", "get-url", "origin"], { on, timeout: 8000 }).then((r) => slugOf(r.stdout.trim()), () => null));
    }
    return this.remotes.get(key);
  }

  // Titles and states of the issues and PRs on the cards, from GitHub: only while the board is open, each asked
  // again after 10 minutes while open and 6 hours once merged or closed. Without an answer the numbers stay.
  lookup(cx) {
    if (this.looking) return;
    this.looking = true;
    cx.spawn(async (cx) => {
      try {
        const cards = await Promise.all([...this.rows].filter(([, x]) => !x.fail && x.refs?.length).map(async ([address, x]) => {
          const on = machineOf(address);
          const cwd = this.live.get(address)?.cwd ?? x.cwd ?? null;
          const repo = x.repo ?? await this.remote(on, cwd);
          this.repos.set(address, repo);
          return { on, cwd, repo, refs: x.refs };
        }));
        const now = Date.now();
        const groups = wanted(cards, this.refs, now).filter((g) => now - (this.failed.get(g.key) ?? 0) > RETRY_MS);
        await Promise.all(groups.map(async (g) => {
          let found = null;
          try {
            const r = await exec("sh", ["-c", LOOKUP, "sh", g.cwd ?? "", refsQuery(g.repo, g.numbers)], { on: g.on, timeout: 20000 });
            found = parseRefs(r.stdout, g.repo, g.numbers, Date.now());
          } catch { /* out of reach */ }
          if (found) Object.assign(this.refs, found);
          else this.failed.set(g.key, Date.now());
        }));
        if (groups.length) {
          this.refs = prune(this.refs, Date.now());
          localStorage.setItem("refs", JSON.stringify(this.refs));
        }
      } finally {
        this.looking = false;
        cx.notify();
      }
    });
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  go(a) {
    this.close();
    run("pane.focus", { pane: a.pane });
  }

  key(e, cx, list, cols) {
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform) return;
    const k = e.key;
    const at = list.findIndex((a) => a.address === this.sel);
    const dir = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" }[k];
    if (k === "r") { cx.stop_propagation(); return this.poll(cx); }
    if (this.talk) {
      // The conversation window: Enter goes to the agent, left and right turn to its neighbors.
      cx.stop_propagation();
      if (k === "escape" || k === "q") this.talk = null;
      else if (k === "enter") return list[at] ? this.go(list[at]) : undefined;
      else if (dir === "left" || dir === "right") {
        const next = list[at + (dir === "left" ? -1 : 1)];
        if (next) this.sel = this.talk = next.address;
      } else return;
      return cx.notify();
    }
    if (k === "escape" || k === "q") { cx.stop_propagation(); return this.close(); }
    if (k === "enter" || k === "space") {
      cx.stop_propagation();
      if (list[at]) { this.talk = list[at].address; cx.notify(); }
      return;
    }
    if (/^[1-9]$/.test(k)) { cx.stop_propagation(); if (list[Number(k) - 1]) this.go(list[Number(k) - 1]); return; }
    if (!dir) return;
    cx.stop_propagation();
    const next = move(at, dir, cols, list.length);
    if (next < 0) return;
    this.sel = list[next].address;
    this.scroll.scroll_to_item(Math.floor(next / cols));
    cx.notify();
  }

  status(t, a) {
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (a.status === "done") return div().flex_none().px(6).h(18).rounded(5).bg(t.done + "26").text_size(10.5).font_semibold().text_color(t.done).flex().items_center().child("Done");
    return div().size(8).mx(2).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  }

  tag(t, id, text, { color, tip, icon: name } = {}) {
    return h_flex().id(id).flex_none().h(18).px(6).gap(4).items_center().rounded(4)
      .border_1().border_color(color ? `${color}66` : t.border).text_size(10.5).text_color(color ?? t.dim)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(Boolean(name), (el) => el.child(svg(`${ICON}/${name}.svg`).size(10).flex_none()))
      .child(text);
  }

  // One issue or PR: a mark for its kind in its state's color, the number, GitHub's title, and what this session did.
  ref(t, a, r) {
    const color = r.state === "open" ? t.ansi2 : r.state === "merged" ? t.ansi5 : r.state === "closed" ? t.muted : t.dim;
    const word = { open: "Open", merged: "Merged", closed: "Closed" }[r.state];
    const tip = [r.kind === "pr" ? "PR" : r.kind === "issue" ? "Issue" : null, `#${r.n}`, r.title, word, r.did].filter(Boolean).join(" · ");
    return h_flex().id(`ref-${a.address}-${r.n}`).h(19).flex_none().gap(6).items_center().rounded(4).tooltip(tip)
      .when(Boolean(r.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.raised))
        .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [r.url]); }))
      .child(r.kind === "pr"
        ? svg(`${ICON}/pr.svg`).size(11).flex_none().text_color(color)
        : div().size(8).mx(1.5).flex_none().rounded(4).border(1.5).border_color(color).when(r.state === "closed", (el) => el.bg(color)))
      .child(div().flex_none().font_semibold().text_color(color).child(`#${r.n}`))
      .child(div().flex_1().min_w(0).truncate().text_color(r.title ? t.foreground : t.dim).child(r.title ?? r.did ?? ""))
      .when(Boolean(word), (el) => el.child(div().flex_none().text_size(10.5).text_color(color).child(word)))
      .when(Boolean(r.did && r.title), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(r.did)));
  }

  // What the seat and the conversation window both say about an agent.
  facts(t, a) {
    const x = this.rows.get(a.address);
    const s = x && !x.fail ? x : null;
    const live = this.live.get(a.address);
    // A step logged before the latest instruction belongs to the turn before it.
    const step = s?.doing && (!s.promptAt || s.doing.at >= s.promptAt) ? s.doing : null;
    const said = lead(s?.reply);
    const state = a.status === "working" ? { label: "現在", color: t.working, text: oneLine(live?.msg || step?.intent || step?.tool) || "工作中", at: step?.at }
      : a.status === "blocked" ? { label: "等你", color: t.blocked, text: said || "等你回應" }
      : a.status === "done" ? { label: "結果", color: t.done, text: said || "完成了" }
      : { label: "結果", color: t.dim, text: said || "閒置" };
    return {
      x, s, live, state,
      machine: machineOf(a.address),
      title: clean(s?.title) || clean(a.title) || a.program?.name || a.address,
      where: [a.space_name, /^\d+$/.test(a.tab_name ?? "") ? null : a.tab_name].filter(Boolean).join(" / "),
    };
  }

  // One seat at scale `u`: what the agent is doing in a bubble of two lines, the character, the session title and
  // where it runs.
  seat(t, a, index, now, u) {
    const f = this.facts(t, a);
    const on = a.address === this.sel;
    const quiet = a.status === "idle";
    const sub = [f.where || a.program?.name, f.machine].filter(Boolean).join(" · ");
    const k = Math.min(u, TEXT_MAX);
    const say = 11 * k;
    return v_flex().id(`seat-${a.address}`).relative().flex_none().w(SEAT_W * u).px(8 * u).pt(8 * u).pb(7).gap(2).items_center().rounded(10)
      .bg(t.surface).border_1().border_color(on ? t.accent : a.status === "blocked" ? t.blocked + "88" : t.border)
      // Under the conversation window a seat takes no pointer.
      .when(!this.talk, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.sel = this.talk = a.address; cx.notify(); }))
      .child(v_flex().id(`say-${a.address}`).w_full().h(say * 3 + 12).flex_none().justify_end().tooltip(f.state.text)
        .child(div().w_full().max_h(say * 3 + 8).overflow_hidden().px(7).py(3).rounded(8).bg(t.raised)
          .border_1().border_color(quiet ? t.border : f.state.color + "99")
          .text_center().text_size(say).text_color(quiet ? t.muted : t.foreground).child(f.state.text)))
      .child(figure(t, a, this.looks.get(a.address) ?? 0, u))
      .child(div().id(`name-${a.address}`).w_full().truncate().text_center().text_size(12 * k).font_semibold().tooltip(f.title).child(f.title))
      .child(h_flex().w_full().gap(5).items_center().justify_center().text_size(10.5 * k).text_color(t.dim)
        .child(div().min_w(0).truncate().child(sub))
        .when(a.since != null, (el) => el.child(div().flex_none().child(span(now - a.since)))))
      .when(index < 9, (el) => el.child(div().absolute().left(6).top(6).w(16).h(16).rounded(4).border_1().border_color(t.border).bg(t.surface)
        .text_size(10).text_color(t.dim).flex().items_center().justify_center().child(String(index + 1))));
  }

  // The conversation with one agent: its latest instructions with what it answered, newest first, then its tasks
  // and the issues and PRs of its session.
  conversation(t, a, now, width, height) {
    const f = this.facts(t, a);
    const s = f.s;
    const w = Math.max(320, Math.min(780, width - 56));
    const asks = (s?.asks?.length ? s.asks : s?.prompt ? [{ text: s.prompt, at: s.promptAt, reply: s.reply }] : []).slice().reverse();
    const plan = s?.plan?.total ? s.plan : null;
    const phases = (plan?.phases ?? []).filter((p) => p.name);
    const refs = (s?.refs ?? []).map((r) => refView(r, s.repo ?? this.repos.get(a.address) ?? null, this.refs)).filter((r) => !r.missing);
    const alerts = s ? alertsOf(s, a.status, now).filter((al) => al.key !== "ctx") : [];
    const ctx = s ? ctxPct(s) : null;
    const pr = s?.pr?.match(/\/pull\/(\d+)/)?.[1];
    const cwd = home(f.live?.cwd ?? s?.cwd ?? "");
    const who = a.program?.name ?? "Agent";

    const said = (mine, name, at, lines, color) => h_flex().flex_none().when(mine, (el) => el.justify_end())
      .child(v_flex().max_w(Math.round(w * 0.84)).px(10).py(7).gap(2).rounded(10)
        .bg(mine ? t.accent + "22" : t.surface).border_1().border_color(mine ? t.accent + "66" : t.border)
        .child(h_flex().gap(6).text_size(10.5).text_color(t.dim)
          .child(div().font_semibold().text_color(mine ? t.accent : t.muted).child(name))
          .when(Boolean(at), (el) => el.child(div().child(ago(at, now)))))
        .children(lines.map((l) => div().text_color(color ?? t.foreground).child(l))));
    const talk = asks.flatMap((q, i) => {
      const answer = paras(q.reply);
      // Newest first, and within an exchange the instruction before its answer.
      return [
        said(true, "你", q.at, paras(q.text, 8)),
        answer.length ? said(false, who, null, answer)
          : i === 0 && a.status === "working" ? said(false, who, null, ["還在處理，尚未回覆"], t.dim)
          : null,
      ].filter(Boolean);
    });
    const section = (text) => div().flex_none().pt(4).text_size(10.5).font_semibold().text_color(t.dim).child(text);

    return v_flex().id("talk").w(w).max_h(Math.max(240, height - 56)).p(14).gap(10).rounded(12)
      .bg(t.popover).border_1().border_color(t.border)
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().gap(12).items_center()
        .child(figure(t, a, this.looks.get(a.address) ?? 0))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().truncate().text_size(15).font_bold().child(f.title))
          .child(h_flex().gap(7).items_center().text_size(11.5).text_color(t.muted)
            .child(div().min_w(0).truncate().child([f.where || who, f.machine].filter(Boolean).join(" · ")))
            .child(this.status(t, a))
            .when(a.since != null, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(span(now - a.since)))))
          .child(h_flex().id("talk-now").gap(7).items_center().tooltip(f.state.text)
            .child(div().flex_none().text_size(10.5).font_semibold().text_color(f.state.color).child(f.state.label))
            .child(div().flex_1().min_w(0).truncate().child(f.state.text))
            .when(Boolean(f.state.at), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(ago(f.state.at, now))))))
        .child(v_flex().flex_none().gap(6).items_end()
          .child(div().id("talk-go").px(10).h(26).rounded(6).bg(t.accent).text_color(t.background).font_semibold()
            .flex().items_center().cursor_pointer().tooltip("切到這個 agent 的終端機").child("前往 ⏎")
            .on_click((_e, cx) => { cx.stop_propagation(); this.go(a); }))
          .child(div().text_size(10.5).text_color(t.dim).child("← → 換人 · Esc 返回"))))
      .child(v_flex().id("talk-body").flex_1().min_h(0).gap(7).pr(6).overflow_y_scrollbar()
        .child(section(asks.length ? `你們最近談的（最新在上，最多 5 段）` : "對話"))
        .when(!asks.length, (el) => el.child(div().text_color(t.dim)
          .child(f.x?.fail === "nosession" ? "找不到這個 agent 的 session 檔" : s ? "這個 session 還沒有你的指令。" : this.at ? "讀不到這個 agent 的對話（需要 jq 與 lsof，且是 omp、Claude Code 或 Codex）。" : "讀取中…")))
        .children(talk)
        .when(Boolean(plan), (el) => el.child(section("任務"))
          .child(h_flex().flex_none().gap(8).items_center()
            .child(div().flex_none().font_semibold().text_color(plan.done === plan.total ? t.done : t.foreground).child(`${plan.done}/${plan.total}`))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plan.current ?? "")))
          .when(phases.length > 1, (el) => el.children(phases.map((p) => h_flex().flex_none().gap(8).text_color(t.muted)
            .child(div().w(34).flex_none().text_color(p.done === p.total ? t.done : t.dim).child(`${p.done}/${p.total}`))
            .child(div().flex_1().min_w(0).truncate().child(p.name))))))
        .when(refs.length > 0, (el) => el.child(section("Issue / PR"))
          .children(refs.slice(0, REFS_SHOWN).map((r) => this.ref(t, a, r)))
          .when(refs.length > REFS_SHOWN, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim)
            .child(`還有 ${refs.length - REFS_SHOWN} 個：${refs.slice(REFS_SHOWN).map((r) => `#${r.n}`).join(" ")}`)))))
      .child(h_flex().flex_none().flex_wrap().gap(4).items_center()
        .when(Boolean(cwd), (el) => el.child(div().min_w(0).max_w(320).truncate().text_size(10.5).text_color(t.dim).child(cwd)))
        .when(Boolean(pr), (el) => el.child(this.tag(t, `pr-${a.address}`, `#${pr}`, { icon: "pr", color: t.accent, tip: s.pr }).cursor_pointer()
          .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [s.pr]); })))
        .when(ctx >= CTX_SHOW, (el) => el.child(this.tag(t, `ctx-${a.address}`, `ctx ${ctx}%`, { color: ctx >= CTX_WARN ? t.blocked : null, tip: `上下文已用 ${ctx}%` })))
        .when(s?.cost > 0 && !s.unpriced, (el) => el.child(this.tag(t, `cost-${a.address}`, fmtCost(s.cost))))
        .children(alerts.map((al) => this.tag(t, `al-${a.address}-${al.key}`, al.short, { icon: "alert", color: t.blocked, tip: al.detail ? `${al.head}：${al.detail}` : al.head }))));
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const list = seats(agents());
    this.looks = assign(this.looks, list.map((a) => a.address));
    if (!list.some((a) => a.address === this.sel)) this.sel = (list.find((a) => a.focused) ?? list[0])?.address ?? null;
    const open = this.talk ? list.find((a) => a.address === this.talk) ?? null : null;
    if (!open) this.talk = null;
    const zoom = settings()?.zoom ?? 1;
    const width = (this.width ?? 1200) / zoom, height = (this.height ?? 800) / zoom;
    // The floor is the dialog without its padding, the header and the scrollbar's gutter.
    const { cols, scale } = layout(list.length, width - 34, height - 64);
    const n = { blocked: 0, done: 0, working: 0, idle: 0 };
    for (const a of list) if (a.status in n) n[a.status]++;

    const count = (id, text, color) => div().id(id).flex_none().px(7).h(19).rounded(5).bg(color + "26").text_size(11).font_semibold().text_color(color).flex().items_center().child(text);
    const head = h_flex().flex_none().h(26).gap(8).items_center()
      .child(div().text_size(15).font_bold().child("Agent Office"))
      .child(div().text_size(11.5).text_color(t.dim).child(`${list.length} 個 agent`))
      .when(n.blocked > 0, (el) => el.child(count("n-blocked", `${n.blocked} 舉手等你`, t.blocked)))
      .when(n.done > 0, (el) => el.child(count("n-done", `${n.done} 完成`, t.done)))
      .when(n.working > 0, (el) => el.child(count("n-working", `${n.working} 工作中`, t.working)))
      .child(div().flex_1())
      .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child("點人或 Enter 看對話 · hjkl 移動 · 1-9 直接前往 · r 更新 · Esc 關閉"))
      .child(div().text_size(10.5).text_color(t.dim).child(this.at ? `更新 ${clock(this.at)}` : "讀取中…"))
      .child(div().id("board-refresh").flex_none().p(4).rounded(5).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("重新讀取")
        .on_click((_e, cx) => this.poll(cx))
        .child(svg(`${ICON}/refresh.svg`).size(13)));

    const rows = [];
    for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols));
    // Rows are as wide as a full one, so a short last row starts under the first seat.
    const floor = v_flex().id("board-grid").flex_1().min_h(0).gap(SEAT_GAP).pr(6).items_center().overflow_y_scrollbar().track_scroll(this.scroll)
      .children(rows.map((r, ri) => div().flex().flex_row().flex_none().gap(SEAT_GAP).w(cols * SEAT_W * scale + (cols - 1) * SEAT_GAP)
        .children(r.map((a, ci) => this.seat(t, a, ri * cols + ci, now, scale)))));

    return v_flex().id("agent-board").relative().track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx, list, cols))
      .on_size_change((size, cx) => {
        if (size.width === this.width && size.height === this.height) return;
        this.width = size.width;
        this.height = size.height;
        cx.notify();
      })
      .size_full().p(14).gap(10).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(head)
      .child(list.length ? floor : div().flex_1().text_color(t.dim).child("還沒有 agent 回報狀態。"))
      .when(Boolean(open), (el) => el.child(div().id("talk-scrim").absolute().inset_0().rounded(10).bg("#000000a0")
        .flex().items_center().justify_center()
        .on_click((_e, cx) => { this.talk = null; cx.notify(); })
        .child(this.conversation(t, open, now, width, height))));
  }
}
