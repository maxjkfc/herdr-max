// Every agent on one screen, as an office: each agent is a character at a desk with what it is doing now above its
// head, and one that needs you raises its hand; an idle one leaves its desk for the lounge, and its sub-agents sit
// by it as little helpers. A click opens what you and it said to each other (and lets you answer), its tasks and
// the issues and PRs its session worked with. Opens as a dialog (Ctrl+A → B, or the board button in the Agents header).
// The pictures are in art/: a cast of painted characters, each in four poses at its desk, and the room's furniture
// (watercolors from an image model, cut by scripts/agent-board-sprites.py; cast.js holds their measurements).

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, ScrollHandle, Scrollbar } from "gpui-base";
import { agents, checking, closeOverlay, exec, hc, nextCommand, props, run, setShared, settings, shared, theme, window } from "herdr";
import { JQ_BOARD, JQ_STEP, SUMMARY, CTX_WARN, ago, alertsOf, ctxPct, fmtCost, kindOf, modelsFor } from "./probe.js";
import { CAST, CAST8, PROPS, PROPS8 } from "./cast.js";
import { SEAT_GAP, SEAT_W, assign, clean, focus, home, layout, lead, loungeHeight, oneLine, paras, parseRefs, prune, refView, refsQuery, restFit, seats, slugOf, span, step, toolChip, walkFit, wanted } from "./logic.js";

const POLL_MS = 10000;
const RETRY_MS = 5 * 60000; // a GitHub lookup that failed is not tried again sooner
const REFS_SHOWN = 10; // issue / PR lines in the conversation window; the rest are one line of numbers
const CTX_SHOW = 60;
const ICON = "mods/agent-info/icons";
const TEXT_MAX = 1.6; // a seat's text grows with it, up to this

// The office is drawn in one of two skins, each with its own pictures and colors whatever the theme. `paint`: a
// watercolor on paper, a cottage room; the paintings are light, and their soft edges only sit well on the paper
// they were painted on. `pixel`: the same cast as 8-bit sprites in an office with carpet tiles, a copier, a water
// cooler and a vending machine, square corners, and the idle walking about instead of sitting down.
// ink / faded: text on the floor; pen / penFaded: text on a sheet (a bubble, the clock); rooms: a Space's patch of
// floor, washed with `wash` (alpha). lounge: what stands under the desks, each piece's height as a share of the
// tallest: on the left, in the middle, on the right. nook: what stays at the two ends when the idle sit there (the
// right end goes first when they need the room); where they walk the whole lounge stays.
const SKINS = {
  paint: {
    label: "水彩", art: "mods/agent-board/art", cast: CAST, props: PROPS, square: false, walks: false, floor: null,
    paper: "#f3e9d2", wall: "#e4d3ae", wood: "#a8794f", sheet: "#fffaf0",
    ink: "#4a3528", faded: "#8a7560", pen: "#4a3528", penFaded: "#8a7560",
    rooms: ["#c0504d", "#4f7fa8", "#6f9a5b", "#d9a441", "#8a6fa8", "#3f8f8f"], wash: "1e",
    lounge: { left: [["shelf", 1], ["plant", 0.8]], mid: ["lounge", 0.85], right: [["plant", 0.65], ["stove", 0.9], ["cabinet", 0.7]] },
    nook: [[["shelf", 1], ["lounge", 0.8]], [["plant", 0.65], ["stove", 0.9], ["cabinet", 0.7]]],
  },
  pixel: {
    label: "8-bit", art: "mods/agent-board/art8", cast: CAST8, props: PROPS8, square: true, walks: true, floor: "floor",
    paper: "#d6cfbf", wall: "#b9c6d2", wood: "#5f574f", sheet: "#fff1e8",
    ink: "#1d2b53", faded: "#5f574f", pen: "#1d2b53", penFaded: "#5f574f",
    rooms: ["#ff004d", "#29adff", "#00a651", "#ffa300", "#7e2553", "#008751"], wash: "26",
    lounge: { left: [["shelf", 1], ["copier", 0.8]], mid: ["lounge", 0.8], right: [["plant", 0.7], ["cooler", 0.85], ["counter", 0.7], ["vending", 1]] },
  },
};
const FLOOR_WIDE = 30 / 17; // the carpet picture's width over its height
const STYLE_KEY = "agent-board.style"; // which skin, kept across restarts
let skin = SKINS.paint; // the one being drawn: render() sets it first
const R = (n) => (skin.square ? 0 : n); // a corner's radius in this skin
const SPRITE = 150; // a character's square in a seat SEAT_W wide
// How wide pieces of furniture stand side by side, in heights of the tallest, with a gap each.
const wideOf = (pieces) => pieces.reduce((sum, [name, tall]) => sum + tall * skin.props[name] + 0.08, 0);
const HELPERS_SHOWN = 3;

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
const two = (n) => String(n).padStart(2, "0");
/** "17:46:05", or "17:46" without `seconds`. */
function clock(ms, seconds = true) {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}${seconds ? `:${two(d.getSeconds())}` : ""}`;
}

// How tall seat() draws a seat at scale `u`: the bubble with its tag, the character, three lines of text and the bar.
const seatHeight = (u) => { const k = Math.min(u, TEXT_MAX); return 30 + 100 * k + SPRITE * u; };
// How full an agent's context is, as a color: plenty left, getting full, nearly out.
const ctxColor = (pct) => (pct >= CTX_WARN ? "#c0504d" : pct >= CTX_SHOW ? "#d9a441" : "#6f9a5b");
const prop = (name, tall) => image(`${skin.art}/${name}.webp`).flex_none().h(tall).w(tall * skin.props[name]);
// The pose a character is drawn in for an agent's state.
const poseOf = (who, status) => (status in who.top ? status : "working");

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A character of the cast at its desk at scale `u`, in the pose of the agent's state: typing, an arm up for help,
// cheering, or asleep. It sways as it works, hops while it waits for you and breathes slowly in its sleep.
function figure(who, status, u = 1) {
  const pose = poseOf(who, status);
  const size = SPRITE * u;
  const sway = { working: [1.5, 900], blocked: [3, 480], idle: [1, 2600] }[pose];
  return div().relative().flex_none().w(size).h(size)
    .child(image(`${skin.art}/${who.id}-${pose}.webp`).absolute().left(0).top(0).w(size).h(size)
      .when(Boolean(sway), (el) => el.loop("top", { from: 0, to: -sway[0] * u, period: sway[1] })));
}

export default class AgentBoard extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.talkScroll = ScrollHandle.new();
    this.rows = new Map(); // address → its session as JQ_BOARD prints it
    this.live = new Map(); // address → { cwd, msg }: where the agent is and the step it reports now
    this.repos = new Map(); // address → the repo its bare issue numbers belong to
    this.remotes = new Map(); // "machine\0folder" → the repo of that folder's origin, or null
    this.models = new Map(); // machine → omp's model rates and context windows
    this.failed = new Map(); // lookup group → when it last failed
    this.looks = new Map(); // address → its character
    this.sel = null;
    this.talk = null; // the agent whose conversation is open
    // What you type to that agent. While the keyboard is in it, the board's own keys are off.
    this.input = InputState.new({ placeholder: "直接跟它說…（Enter 送出）" });
    this.typing = false;
    this.sending = false;
    this.note = null; // { ok, text }: how the last send went
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.say(cx));
    // agent-board.close and agent-board.style, for a key or a script, while the board is open.
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "close") this.close();
        else if (command === "style") this.restyle();
      }
    });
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

  // Switches to the other skin. Every copy of the board follows: the choice is shared, and saved.
  restyle() {
    const names = Object.keys(SKINS);
    setShared(STYLE_KEY, names[(names.findIndex((n) => SKINS[n] === skin) + 1) % names.length]);
  }

  // Opens an agent's conversation (or, with null, closes it) with an empty line to type on.
  turnTo(address, cx) {
    this.talk = address;
    this.toEnd = Boolean(address);
    if (address) this.sel = address;
    this.note = null;
    this.input.set_value("");
    this.handle.focus();
    cx.notify();
  }

  // Sends what was typed to the agent whose conversation is open, as if typed in its terminal. hc refuses while
  // the agent waits at a question or a permission dialog: that one is answered in the terminal.
  say(cx) {
    const address = this.talk, text = this.input.value().trim();
    if (!address || !text || this.sending) return;
    this.sending = true;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["send", address, text]);
        if (r.code === 0) {
          this.input.set_value("");
          this.note = { ok: true, text: "已送出，它收到了。" };
        } else {
          let why = oneLine(r.stderr || r.stdout);
          try { why = JSON.parse(r.stderr).error.message ?? why; } catch { /* not hc's JSON */ }
          this.note = { ok: false, text: `沒送出去：${why || `hc 結束碼 ${r.code}`}` };
        }
      } catch (e) {
        this.note = { ok: false, text: `沒送出去：${String(e.message ?? e)}` };
      } finally {
        this.sending = false;
        cx.notify();
      }
      this.poll(cx);
    });
  }

  // `list`: everyone in key order, the `desks` first seats in `cols` columns and the rest in the lounge.
  key(e, cx, list, cols, desks) {
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform) return;
    const k = e.key;
    // Typing to an agent: the keys are the text's. Esc hands the keyboard back to the board.
    if (this.typing) {
      if (k === "escape") { cx.stop_propagation(); this.handle.focus(); }
      return;
    }
    const at = list.findIndex((a) => a.address === this.sel);
    const dir = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" }[k];
    if (k === "r") { cx.stop_propagation(); return this.poll(cx); }
    if (k === "v") { cx.stop_propagation(); return this.restyle(); }
    if (this.talk) {
      // The conversation window: Enter goes to the agent, i starts typing to it, left and right turn to its neighbors.
      cx.stop_propagation();
      if (k === "escape" || k === "q") return this.turnTo(null, cx);
      if (k === "enter") return list[at] ? this.go(list[at]) : undefined;
      if (k === "i") return list[at]?.status === "blocked" ? undefined : this.input.focus();
      const next = dir === "left" || dir === "right" ? list[at + (dir === "left" ? -1 : 1)] : null;
      if (next) this.turnTo(next.address, cx);
      return;
    }
    if (k === "escape" || k === "q") { cx.stop_propagation(); return this.close(); }
    if (k === "enter" || k === "space") {
      cx.stop_propagation();
      if (list[at]) this.turnTo(list[at].address, cx);
      return;
    }
    if (/^[1-9]$/.test(k)) { cx.stop_propagation(); if (list[Number(k) - 1]) this.go(list[Number(k) - 1]); return; }
    if (!dir) return;
    cx.stop_propagation();
    const next = step(at, dir, cols, desks, list.length - desks);
    if (next < 0) return;
    this.sel = list[next].address;
    if (next < desks) this.scroll.scroll_to_item(Math.floor(next / cols));
    cx.notify();
  }

  status(t, a) {
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(R(5)).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (a.status === "done") return div().flex_none().px(6).h(18).rounded(R(5)).bg(t.done + "26").text_size(10.5).font_semibold().text_color(t.done).flex().items_center().child("Done");
    return div().size(8).mx(2).flex_none().rounded(R(4)).border(1.5).border_color(t.idle ?? t.dim);
  }

  tag(t, id, text, { color, tip, icon: name } = {}) {
    return h_flex().id(id).flex_none().h(18).px(6).gap(4).items_center().rounded(R(4))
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
    return h_flex().id(`ref-${a.address}-${r.n}`).h(19).flex_none().gap(6).items_center().rounded(R(4)).tooltip(tip)
      .when(Boolean(r.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.raised))
        .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [r.url]); }))
      .child(r.kind === "pr"
        ? svg(`${ICON}/pr.svg`).size(11).flex_none().text_color(color)
        : div().size(8).mx(1.5).flex_none().rounded(R(4)).border(1.5).border_color(color).when(r.state === "closed", (el) => el.bg(color)))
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
    const tab = /^\d+$/.test(a.tab_name ?? "") ? null : a.tab_name;
    const views = (s?.refs ?? []).map((r) => refView(r, s.repo ?? this.repos.get(a.address) ?? null, this.refs)).filter((r) => !r.missing);
    // The session's own title goes stale (see focus), so the line under a character is what it is on now.
    const own = clean(s?.title) || clean(a.title) || a.program?.name || a.address;
    const now = focus(s?.asks?.length ? s.asks : s?.prompt ? [{ text: s.prompt }] : [], views, own);
    return {
      x, s, live, state, views, own, now,
      machine: machineOf(a.address),
      title: now.kind === "ref" ? `#${now.ref.n} ${now.text}` : now.kind === "ask" ? `「${now.text}」` : own,
      // Where the line comes from, for a tooltip, with the session's title when the line isn't it.
      about: `${{ ref: "手上還開著的 issue / PR", ask: "你最近交代的", title: "session 標題" }[now.kind]}${now.kind === "title" ? "" : `；session 標題：${own}`}`,
      tab,
      where: [a.space_name, tab].filter(Boolean).join(" / "),
      // The tool of the step it is on, with what the call works on when the log's last call is that tool's.
      tool: a.status === "working" && step?.tool ? toolChip(step.tool, s.target?.tool === step.tool ? s.target.what : "") : null,
      helpers: a.status === "idle" ? [] : x?.helpers ?? [],
      ctx: s ? ctxPct(s) : null,
    };
  }

  // One seat at scale `u`: the character with what the agent is doing in a bubble right above its head (two lines;
  // a raised hand pushes it up), then the seat's number, the session title and where it runs.
  seat(t, a, index, now, u) {
    const f = this.facts(t, a);
    const who = skin.cast[this.looks.get(a.address) ?? 0];
    const on = a.address === this.sel;
    const quiet = a.status === "idle";
    const sub = [f.tab, f.machine].filter(Boolean).join(" · "); // the Space is on the door plate
    const k = Math.min(u, TEXT_MAX);
    const say = 11 * k;
    const size = SPRITE * u, wide = SEAT_W * u - 12;
    const pic = icon(a.program, 12 * k, skin.faded);
    const small = size * 0.25;
    const extra = f.helpers.length - HELPERS_SHOWN;
    const badge = () => div().absolute().right(-4).top(-9 * k).w(18 * k).h(18 * k).rounded(R(9 * k)).flex().items_center().justify_center();
    const mark = a.status === "blocked" ? badge().bg(t.blocked).text_size(12 * k).font_bold().text_color("#ffffff").child("!").loop("opacity", { from: 0.5, to: 1, period: 900 })
      : a.status === "done" ? badge().bg(t.done).child(svg(`${ICON}/check.svg`).size(11 * k).text_color("#ffffff"))
      : quiet ? div().absolute().right(2).top(-15 * k).text_size(11 * k).font_semibold().text_color(skin.faded).frames(["z", "zZ", "zZz", ""], 700)
      : null;
    // No box around a seat: only the selected one is marked, and the one under the pointer.
    return v_flex().id(`seat-${a.address}`).flex_none().w(SEAT_W * u).py(4).gap(2).items_center().rounded(R(14))
      .border_1().border_color(on ? skin.ink + "99" : "#00000000").when(on, (el) => el.bg(skin.ink + "14"))
      // Under the conversation window a seat takes no pointer.
      .when(!this.talk, (el) => el.cursor_pointer().hover((s) => s.bg(skin.ink + "0c"))
        .on_click((_e, cx) => this.turnTo(a.address, cx)))
      .child(div().relative().flex_none().w(wide).h(size + say * 3 + 14 + 12 * k)
        .child(div().absolute().left((wide - size) / 2).bottom(0).child(figure(who, a.status, u)))
        // Its sub-agents at work: little helpers on the floor by the desk.
        .when(f.helpers.length > 0, (el) => el.child(h_flex().id(`helpers-${a.address}`).absolute().right(0).bottom(0).items_end()
          .tooltip(`${f.helpers.length} 個子代理在工作：${f.helpers.join("、")}`)
          .children(f.helpers.slice(0, HELPERS_SHOWN).map((_name, i) => div().relative().flex_none().w(small * 0.8).h(small)
            .child(image(`${skin.art}/helper.webp`).absolute().left(-small * 0.1).top(0).w(small).h(small)
              .loop("top", { from: 0, to: -1.2 * u, period: 700 + i * 160 }))))
          .when(extra > 0, (el) => el.child(div().flex_none().pb(small * 0.2).text_size(10 * k).font_semibold().text_color(skin.ink).child(`+${extra}`)))))
        .child(div().id(`say-${a.address}`).absolute().left(0).right(0).bottom(size * (1 - who.top[poseOf(who, a.status)]) + 4 * u).tooltip(f.state.text)
          .child(div().max_h(say * 3 + 8 + (f.tool ? 5 * k : 0)).overflow_hidden().px(7).pt(f.tool ? 3 + 5 * k : 3).pb(3).rounded(R(12)).bg(skin.sheet)
            .border_1().border_color(quiet ? "#c9b99a" : f.state.color)
            .text_center().text_size(say).text_color(quiet ? skin.penFaded : skin.pen).child(f.state.text))
          // The tool in use, pinned on the bubble's corner.
          .when(Boolean(f.tool), (el) => el.child(div().absolute().left(8).top(-8 * k).max_w(wide * 0.8).h(15 * k).px(5 * k).rounded(R(4)).bg(skin.wood)
            .flex().items_center().text_size(9 * k).font_semibold().text_color(skin.sheet).child(div().truncate().child(f.tool))))
          .when(Boolean(mark), (el) => el.child(mark))))
      // What it is on now, on up to two lines, always two high so the seats of a row line up.
      .child(div().id(`name-${a.address}`).flex().flex_row().w_full().h(36 * k).flex_none().px(6).gap(5 * k).justify_center().overflow_hidden().tooltip(`${f.title}（${f.about}）`)
        .when(index < 9, (el) => el.child(div().flex_none().w(15 * k).h(15 * k).mt(1.5 * k).rounded(R(4)).bg(skin.ink + "20")
          .text_size(9.5 * k).font_semibold().text_color(skin.ink).flex().items_center().justify_center().child(String(index + 1))))
        .child(div().min_w(0).text_center().text_size(12 * k).font_semibold().text_color(skin.ink).child(f.title)))
      .child(h_flex().w_full().gap(5).items_center().justify_center().text_size(10.5 * k).text_color(skin.faded)
        .when(Boolean(pic), (el) => el.child(pic))
        .when(Boolean(sub), (el) => el.child(div().min_w(0).truncate().child(sub)))
        .when(a.since != null, (el) => el.child(div().flex_none().child(span(now - a.since)))))
      // How full its context is, like a health bar.
      .when(f.ctx != null, (el) => el.child(div().id(`ctx-${a.address}`).flex_none().w(wide * 0.5).h(4 * k).mt(2).rounded(R(2 * k)).bg(skin.ink + "22")
        .tooltip(`上下文已用 ${f.ctx}%`)
        .child(div().h_full().w(wide * 0.5 * Math.min(100, f.ctx) / 100).rounded(R(2 * k)).bg(ctxColor(f.ctx)))));
  }

  // An idle agent off duty in the lounge: its character with tea, its title and where it belongs. `size` is the
  // picture's side; what it last said is in the tooltip.
  rester(t, a, index, now, size) {
    const f = this.facts(t, a);
    const who = skin.cast[this.looks.get(a.address) ?? 0];
    const on = a.address === this.sel;
    const text = Math.max(11, Math.min(14, size / 13));
    return v_flex().id(`seat-${a.address}`).flex_none().w(size * 1.2).items_center().rounded(R(12)).tooltip(`${f.title}：${f.state.text}`)
      .border_1().border_color(on ? skin.ink + "99" : "#00000000").when(on, (el) => el.bg(skin.ink + "14"))
      .when(!this.talk, (el) => el.cursor_pointer().hover((s) => s.bg(skin.ink + "0c"))
        .on_click((_e, cx) => this.turnTo(a.address, cx)))
      .child(image(`${skin.art}/${who.id}-rest.webp`).flex_none().w(size).h(size))
      .child(h_flex().w_full().px(3).gap(4).items_center().justify_center()
        .when(index < 9, (el) => el.child(div().flex_none().w(text * 1.3).h(text * 1.3).rounded(R(4)).bg(skin.ink + "20")
          .text_size(text * 0.8).font_semibold().text_color(skin.ink).flex().items_center().justify_center().child(String(index + 1))))
        .child(div().min_w(0).truncate().text_size(text).font_semibold().text_color(skin.ink).child(f.title)))
      .child(div().w_full().px(3).truncate().text_center().text_size(text * 0.86).text_color(skin.faded)
        .child([a.space_name, a.since != null ? span(now - a.since) : null].filter(Boolean).join(" · ")));
  }

  // An idle agent in the 8-bit office: it walks its stretch of the break area, `from`..`to` px from the area's
  // left and back, a little nearer and farther as it goes, two steps in turn, wearing its title on a plate.
  // `size` is its picture's side, `wide` the plate's room, `lift` how far it strays upward. All of it is native
  // animation: nothing redraws.
  walker(t, a, index, now, size, wide, from, to, lift) {
    const f = this.facts(t, a);
    const who = skin.cast[this.looks.get(a.address) ?? 0];
    const on = a.address === this.sel;
    const text = Math.max(11, Math.min(13, size / 9));
    const pace = 24 + (index * 7) % 13; // px a second, not the same for everyone
    const step = (n, a0, a1) => image(`${skin.art}/${who.id}-walk${n}.webp`).absolute().left(0).top(0).w(size).h(size)
      // Far out of 0..1 either way, so it is fully there or fully gone: the two pictures take turns.
      .loop("opacity", { from: a0, to: a1, period: 520, easing: "linear" });
    const about = [a.space_name, a.since != null ? span(now - a.since) : null].filter(Boolean).join(" · ");
    return div().absolute().bottom((index % 3) * 8).left(from).w(wide)
      .when(to !== from, (el) => el.loop("left", { from, to, period: Math.max(4000, Math.round(Math.abs(to - from) / pace * 2000)), easing: "linear" }))
      .child(v_flex().id(`seat-${a.address}`).relative().w_full().items_center().tooltip(`${f.title}（${about}）：${f.state.text}`)
        .when(lift > 0, (el) => el.loop("top", { from: 0, to: -lift, period: 5200 + (index * 1700) % 4100 }))
        .when(!this.talk, (el) => el.cursor_pointer().on_click((_e, cx) => this.turnTo(a.address, cx)))
        .child(div().relative().flex_none().w(size).h(size).child(step(1, -20, 21)).child(step(2, 21, -20)))
        .child(h_flex().flex_none().max_w(wide).h(text * 1.7).px(4).gap(4).items_center().bg(on ? skin.ink : skin.sheet)
          .border_1().border_color(skin.ink).text_color(on ? skin.sheet : skin.ink)
          .when(index < 9, (el) => el.child(div().flex_none().text_size(text * 0.85).font_bold().child(String(index + 1))))
          .child(div().min_w(0).truncate().text_size(text).font_semibold().child(f.title))));
  }

  // The break area of the 8-bit office, `w` × `h`, with the idle walking in it, in front of the furniture: each
  // has a stretch that reaches well into its neighbors', so they pass one another.
  yard(t, people, first, now, w, h) {
    const fit = walkFit(people.length, w, h);
    return div().absolute().left(18).bottom(6).w(w).h(h)
      .children(people.slice(0, fit.shown).map((a, i) => this.walker(t, a, first + i, now, fit.size, fit.wide, ...fit.stretches[i], fit.lift)))
      .when(people.length > fit.shown, (el) => el.child(div().absolute().right(4).top(0).px(4).bg(skin.sheet).text_size(11).font_semibold().text_color(skin.ink)
        .child(`還有 ${people.length - fit.shown} 個在走動`)));
  }

  // The back wall: windows on the day or the night, a cork board, the time and a painting.
  wall(h, width, now) {
    const tall = h - 14;
    const hour = new Date(now).getHours();
    const pane = `window-${hour >= 6 && hour < 18 ? "day" : "night"}`;
    const each = Math.max(1, Math.min(3, Math.floor((width - tall * 3.4) / (tall * 3))));
    const panes = () => Array.from({ length: each }, () => prop(pane, tall));
    return h_flex().flex_none().h(h).px(20).items_center().justify_around().bg(skin.wall).border_b(5).border_color(skin.wood)
      .children(panes())
      .child(prop("board", tall))
      .child(div().flex_none().px(tall * 0.14).h(Math.round(tall * 0.36)).rounded(R(6)).bg(skin.sheet).border(2).border_color(skin.wood)
        .flex().items_center().text_size(Math.round(tall * 0.2)).font_bold().text_color(skin.pen).child(clock(now, false)))
      .child(prop("picture", tall))
      .children(panes());
  }

  // What stands on the floor under the desks when there is room: `h` is the tallest piece.
  lounge(h) {
    const piece = ([name, tall]) => prop(name, h * tall);
    return h_flex().absolute().left(18).right(18).bottom(6).items_end().justify_between()
      .child(h_flex().items_end().gap(h * 0.06).children(skin.lounge.left.map(piece)))
      .child(piece(skin.lounge.mid))
      .child(h_flex().items_end().gap(h * 0.06).children(skin.lounge.right.map(piece)));
  }

  // The lounge with the idle agents in it, `h` high in a floor `w` wide: they sit between the furniture at its two
  // ends, which makes way (the right end first) when they need the room. `first`: the first one's place in key order.
  nook(t, people, first, now, w, h) {
    if (skin.walks) {
      // The whole lounge stays, as tall as fits the width, and they walk the floor's width in front of it.
      const all = [...skin.lounge.left, skin.lounge.mid, ...skin.lounge.right];
      return div().absolute().left(0).right(0).bottom(0).h(h + 6)
        .child(this.lounge(Math.min(h, Math.floor((w - 36) / (wideOf(all) + 0.2)))))
        .child(this.yard(t, people, first, now, w - 36, h));
    }
    const piece = ([name, tall]) => prop(name, h * tall);
    let ends = skin.nook, fit = null;
    for (const keep of [2, 1, 0]) {
      ends = skin.nook.slice(0, keep);
      fit = restFit(people.length, w - 36 - 24 - h * ends.reduce((sum, end) => sum + wideOf(end), 0), h - 8, 46);
      if (fit.shown === people.length && fit.size >= 84) break;
    }
    const hidden = people.length - fit.shown;
    return h_flex().absolute().left(18).right(18).bottom(6).h(h).gap(12).items_end()
      .when(ends.length > 0, (el) => el.child(h_flex().flex_none().items_end().gap(h * 0.06).children(ends[0].map(piece))))
      .child(div().flex_1().min_w(0).h_full().flex().flex_row().flex_wrap().items_end().justify_center().gap(4)
        .children(people.slice(0, fit.shown).map((a, i) => this.rester(t, a, first + i, now, fit.size)))
        .when(hidden > 0, (el) => el.child(div().flex_none().px(8).pb(14).text_size(11).font_semibold().text_color(skin.faded).child(`還有 ${hidden} 個在休息`))))
      .when(ends.length > 1, (el) => el.child(h_flex().flex_none().items_end().gap(h * 0.06).children(ends[1].map(piece))));
  }

  // The conversation with one agent: its latest instructions with what it answered, newest first, then its tasks
  // and the issues and PRs of its session.
  conversation(t, a, now, width, height) {
    const f = this.facts(t, a);
    const s = f.s;
    const w = Math.max(320, Math.min(780, width - 56));
    const asks = (s?.asks?.length ? s.asks : s?.prompt ? [{ text: s.prompt, at: s.promptAt, reply: s.reply }] : []);
    const plan = s?.plan?.total ? s.plan : null;
    const phases = (plan?.phases ?? []).filter((p) => p.name);
    const refs = f.views;
    const alerts = s ? alertsOf(s, a.status, now).filter((al) => al.key !== "ctx") : [];
    const ctx = s ? ctxPct(s) : null;
    const pr = s?.pr?.match(/\/pull\/(\d+)/)?.[1];
    const cwd = home(f.live?.cwd ?? s?.cwd ?? "");
    const who = a.program?.name ?? "Agent";

    const said = (mine, name, at, lines, color) => h_flex().flex_none().when(mine, (el) => el.justify_end())
      .child(v_flex().max_w(Math.round(w * 0.84)).px(10).py(7).gap(2).rounded(R(10))
        .bg(mine ? t.accent + "22" : t.surface).border_1().border_color(mine ? t.accent + "66" : t.border)
        .child(h_flex().gap(6).text_size(10.5).text_color(t.dim)
          .child(div().font_semibold().text_color(mine ? t.accent : t.muted).child(name))
          .when(Boolean(at), (el) => el.child(div().child(ago(at, now)))))
        .children(lines.map((l) => div().text_color(color ?? t.foreground).child(l))));
    const talk = asks.flatMap((q, i) => {
      const answer = paras(q.reply);
      // Oldest first, as in a chat, and within an exchange the instruction before its answer.
      return [
        said(true, "你", q.at, paras(q.text, 8)),
        answer.length ? said(false, who, null, answer)
          : i === asks.length - 1 && a.status === "working" ? said(false, who, null, ["還在處理，尚未回覆"], t.dim)
          : null,
      ].filter(Boolean);
    });
    const section = (text) => div().flex_none().pt(4).text_size(10.5).font_semibold().text_color(t.dim).child(text);

    // Tasks and issues first, then the exchanges, the newest last, next to where you type; it opens scrolled there.
    const body = [
      ...(plan ? [section("任務"),
        h_flex().flex_none().gap(8).items_center()
          .child(div().flex_none().font_semibold().text_color(plan.done === plan.total ? t.done : t.foreground).child(`${plan.done}/${plan.total}`))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plan.current ?? "")),
        ...(phases.length > 1 ? phases.map((p) => h_flex().flex_none().gap(8).text_color(t.muted)
          .child(div().w(34).flex_none().text_color(p.done === p.total ? t.done : t.dim).child(`${p.done}/${p.total}`))
          .child(div().flex_1().min_w(0).truncate().child(p.name))) : [])] : []),
      ...(refs.length ? [section("Issue / PR"),
        ...refs.slice(0, REFS_SHOWN).map((r) => this.ref(t, a, r)),
        ...(refs.length > REFS_SHOWN ? [div().flex_none().text_size(10.5).text_color(t.dim)
          .child(`還有 ${refs.length - REFS_SHOWN} 個：${refs.slice(REFS_SHOWN).map((r) => `#${r.n}`).join(" ")}`)] : [])] : []),
      section(asks.length ? "你們最近談的（最新在下，最多 5 段）" : "對話"),
      ...(asks.length ? talk : [div().text_color(t.dim)
        .child(f.x?.fail === "nosession" ? "找不到這個 agent 的 session 檔" : s ? "這個 session 還沒有你的指令。" : this.at ? "讀不到這個 agent 的對話（需要 jq 與 lsof，且是 omp、Claude Code 或 Codex）。" : "讀取中…")]),
    ];
    if (this.toEnd && asks.length) {
      this.toEnd = false;
      this.talkScroll.scroll_to_item(body.length - 1);
    }

    return v_flex().id("talk").w(w).p(14).gap(10).rounded(R(12))
      .bg(t.popover).border_1().border_color(t.border)
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().gap(12).items_center()
        .child(div().flex_none().p(4).rounded(R(12)).bg(skin.paper).child(figure(skin.cast[this.looks.get(a.address) ?? 0], a.status, 0.7)))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().id("talk-title").truncate().text_size(15).font_bold().tooltip(`${f.title}（${f.about}）`).child(f.title))
          .child(h_flex().gap(7).items_center().text_size(11.5).text_color(t.muted)
            .child(div().min_w(0).truncate().child([f.where || who, f.machine, f.now.kind === "title" ? null : f.own].filter(Boolean).join(" · ")))
            .child(this.status(t, a))
            .when(a.since != null, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(span(now - a.since)))))
          .child(h_flex().id("talk-now").gap(7).items_center().tooltip(f.state.text)
            .child(div().flex_none().text_size(10.5).font_semibold().text_color(f.state.color).child(f.state.label))
            .child(div().flex_1().min_w(0).truncate().child(f.state.text))
            .when(Boolean(f.state.at), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(ago(f.state.at, now))))))
        .child(v_flex().flex_none().gap(6).items_end()
          .child(div().id("talk-go").px(10).h(26).rounded(R(6)).bg(t.accent).text_color(t.background).font_semibold()
            .flex().items_center().cursor_pointer().tooltip("切到這個 agent 的終端機").child("前往 ⏎")
            .on_click((_e, cx) => { cx.stop_propagation(); this.go(a); }))
          .child(div().text_size(10.5).text_color(t.dim).child("← → 換人 · i 打字 · Esc 返回"))))
      // The exchanges scroll under a height of their own: a scroll area sized only by the window around it grows
      // to its content and never scrolls. 300 is the rest of the window: header, input, footer and margins.
      .child(div().relative().flex_none().child(Scrollbar.vertical("talk-body").absolute().inset_0())
        .child(v_flex().id("talk-body").max_h(Math.max(120, height - 300)).gap(7).pr(10).overflow_y_scroll().track_scroll(this.talkScroll).children(body)))
      // Answering from here: what you type goes to its terminal. Not while it waits at a dialog.
      .child(a.status === "blocked"
        ? div().flex_none().text_size(11.5).text_color(t.blocked).child("它正在等你回答終端機裡的問題或確認框，這裡送不進去：按「前往」處理。")
        : h_flex().flex_none().gap(8).items_center()
          .child(Input.new(this.input).flex_1().h(32).px(10).rounded(R(8)).border_1().border_color(this.typing ? t.accent : t.border)
            .bg(t.background).text_size(12.5).text_color(t.foreground))
          .child(div().id("talk-send").flex_none().px(12).h(28).rounded(R(6)).bg(t.raised).text_color(t.foreground).font_semibold()
            .flex().items_center().cursor_pointer().hover((s) => s.bg(t.hover)).child(this.sending ? "送出中…" : "送出")
            .on_click((_e, cx) => { cx.stop_propagation(); this.say(cx); })))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_size(11).text_color(this.note.ok ? t.done : t.blocked).child(this.note.text)))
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
    skin = SKINS[shared(STYLE_KEY)] ?? SKINS.paint;
    // Whoever has work or news sits at a desk; the idle are in the lounge. Keys and numbers go desks first.
    const everyone = seats(agents());
    const working = everyone.filter((a) => a.status !== "idle"), resting = everyone.filter((a) => a.status === "idle");
    const list = [...working, ...resting];
    // A room is a Space by its name: the same project's Spaces on several machines share one.
    const spaces = [...new Set(everyone.map((a) => a.space_name ?? ""))];
    this.looks = assign(this.looks, everyone.map((a) => a.address), skin.cast.length);
    if (!list.some((a) => a.address === this.sel)) this.sel = (list.find((a) => a.focused) ?? list[0])?.address ?? null;
    const open = this.talk ? list.find((a) => a.address === this.talk) ?? null : null;
    if (!open) this.talk = null;
    const zoom = settings()?.zoom ?? 1;
    const width = (this.width ?? 1200) / zoom, height = (this.height ?? 800) / zoom;
    // The room is the dialog without its padding and header; its floor is what the wall leaves, less the gutter of
    // the scrollbar and a margin above the first row.
    const wallH = Math.max(90, Math.min(150, Math.round(height * 0.13)));
    const floorW = width - 36, floorH = height - 66 - wallH - 12;
    // People in the lounge get a third of the floor (all of it when nobody is at a desk); an empty lounge is only
    // furniture, drawn in what the desks leave.
    const nookH = !resting.length ? 0 : Math.round(working.length ? Math.max(150, Math.min(380, floorH * 0.32)) : Math.min(380, floorH - 20));
    const deskH = floorH - (nookH ? nookH + 12 : 0);
    const { cols, scale } = layout(working.length, floorW, deskH);
    const rowCount = Math.ceil(working.length / cols);
    const rowsH = rowCount * seatHeight(scale) + Math.max(0, rowCount - 1) * SEAT_GAP;
    const loungeH = nookH ? 0 : loungeHeight(floorW, deskH - rowsH, wideOf([...skin.lounge.left, skin.lounge.mid, ...skin.lounge.right]) + 0.2);
    // What neither the desks nor the lounge take spreads the rows apart, as aisles, and the seats of a row a little.
    const aisle = Math.max(0, Math.floor((deskH - rowsH - (loungeH ? loungeH + 12 : 0)) / (rowCount + 1)));
    const between = SEAT_GAP + Math.max(0, Math.min(SEAT_W * scale * 0.25, (floorW - cols * SEAT_W * scale - (cols - 1) * SEAT_GAP) / (cols + 1)));
    const n = { blocked: 0, done: 0, working: 0, idle: 0 };
    for (const a of list) if (a.status in n) n[a.status]++;

    const count = (id, text, color) => div().id(id).flex_none().px(7).h(19).rounded(R(5)).bg(color + "26").text_size(11).font_semibold().text_color(color).flex().items_center().child(text);
    const head = h_flex().flex_none().h(26).gap(8).items_center()
      .child(div().text_size(15).font_bold().child("Agent Office"))
      .child(div().text_size(11.5).text_color(t.dim).child(`${list.length} 個 agent`))
      .when(n.blocked > 0, (el) => el.child(count("n-blocked", `${n.blocked} 舉手等你`, t.blocked)))
      .when(n.done > 0, (el) => el.child(count("n-done", `${n.done} 完成`, t.done)))
      .when(n.working > 0, (el) => el.child(count("n-working", `${n.working} 工作中`, t.working)))
      .when(n.idle > 0, (el) => el.child(count("n-idle", `${n.idle} 休息中`, t.dim)))
      .child(div().flex_1())
      .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child("點人或 Enter 看對話 · hjkl 移動 · 1-9 直接前往 · r 更新 · v 換風格 · Esc 關閉"))
      .child(div().text_size(10.5).text_color(t.dim).child(this.at ? `更新 ${clock(this.at)}` : "讀取中…"))
      .child(div().id("board-style").flex_none().px(7).h(19).rounded(R(5)).border_1().border_color(t.border).text_size(11).text_color(t.muted)
        .flex().items_center().cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(`風格：${skin.label}。點一下換成${Object.values(SKINS).find((s) => s !== skin).label}（v）`)
        .on_click(() => this.restyle())
        .child(skin.label))
      .child(div().id("board-refresh").flex_none().p(4).rounded(R(5)).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("重新讀取")
        .on_click((_e, cx) => this.poll(cx))
        .child(svg(`${ICON}/refresh.svg`).size(13)));

    // A row of desks, cut where the Space changes: each run of one Space's seats stands on that Space's patch of
    // floor, and the Space's first seat carries its door plate.
    const rows = [];
    for (let i = 0; i < working.length; i += cols) {
      const bands = [];
      for (let j = i; j < Math.min(i + cols, working.length); j++) {
        const a = working[j];
        const name = a.space_name ?? "";
        if (bands.at(-1)?.name !== name) bands.push({ name, plate: (working[j - 1]?.space_name ?? "") !== name || j === 0, seats: [] });
        bands.at(-1).seats.push(this.seat(t, a, j, now, scale));
      }
      rows.push(bands);
    }
    // Rows are as wide as a full one, so a short last row starts under the first seat.
    // The scrolling column sits in a box of its own: the box keeps the rows off the lounge when they scroll.
    const desks = div().absolute().left(0).right(0).top(0).bottom(nookH ? nookH + 12 : 0).overflow_hidden().child(v_flex().id("board-grid").size_full()
      .pt(12 + aisle).gap(SEAT_GAP + aisle).pr(6).items_center().overflow_y_scrollbar().track_scroll(this.scroll)
      .children(rows.map((bands) => div().flex().flex_row().flex_none().gap(between).w(cols * SEAT_W * scale + (cols - 1) * between)
        .children(bands.map((b) => h_flex().relative().flex_none().gap(between).rounded(R(18)).bg(skin.rooms[spaces.indexOf(b.name) % skin.rooms.length] + skin.wash)
          .children(b.seats)
          .when(b.plate && Boolean(b.name), (el) => el.child(div().absolute().left(12).top(-9).h(18).px(8).rounded(R(5)).bg(skin.wood)
            .border_1().border_color(skin.ink + "66").flex().items_center().text_size(10.5).font_semibold().text_color(skin.sheet).child(b.name))))))));
    const room = v_flex().flex_1().min_h(0).rounded(R(10)).overflow_hidden().bg(skin.paper).border_1().border_color(t.border)
      .child(this.wall(wallH, floorW, now))
      .child(div().relative().flex_1().min_h(0)
        // The carpet, large enough to cover the floor with its tiles square.
        .when(Boolean(skin.floor), (el) => el.child(image(`${skin.art}/${skin.floor}.webp`).absolute().left(0).top(0)
          .w(Math.max(width, height * FLOOR_WIDE)).h(Math.max(width, height * FLOOR_WIDE) / FLOOR_WIDE)))
        .when(loungeH > 0, (el) => el.child(this.lounge(loungeH)))
        .when(nookH > 0, (el) => el.child(this.nook(t, resting, working.length, now, floorW, nookH)))
        .when(working.length > 0, (el) => el.child(desks))
        .when(!list.length, (el) => el.child(div().p(16).text_color(skin.faded).child("還沒有 agent 回報狀態。"))));

    return v_flex().id("agent-board").relative().track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx, list, cols, working.length))
      .on_size_change((size, cx) => {
        if (size.width === this.width && size.height === this.height) return;
        this.width = size.width;
        this.height = size.height;
        cx.notify();
      })
      .size_full().p(14).gap(10).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(head)
      .child(room)
      .when(Boolean(open), (el) => el.child(div().id("talk-scrim").absolute().inset_0().rounded(R(10)).bg("#000000a0")
        .flex().items_center().justify_center()
        .on_click((_e, cx) => this.turnTo(null, cx))
        .child(this.conversation(t, open, now, width, height))));
  }
}
