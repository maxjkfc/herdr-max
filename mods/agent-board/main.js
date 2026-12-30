// Every agent on one screen: what each was asked, what it is doing now, and the issues and PRs its session worked
// with. Opens as a dialog (Ctrl+A → B, or the board button in the Agents header); a card click goes to that agent.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, exec, hc, props, run, settings, theme, window } from "herdr";
import { JQ_BOARD, JQ_STEP, SUMMARY, CTX_WARN, ago, alertsOf, ctxPct, fmtCost, kindOf, modelsFor } from "./probe.js";
import { clean, home, lead, move, oneLine, order, parseRefs, prune, refView, refsQuery, slugOf, span, wanted } from "./logic.js";

const POLL_MS = 10000;
const RETRY_MS = 5 * 60000; // a GitHub lookup that failed is not tried again sooner
const REFS_SHOWN = 4; // issue / PR lines per card; the rest are one line of numbers
const ASKS_SHOWN = 3;
const CTX_SHOW = 60;
const ICON = "mods/agent-info/icons";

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
    this.sel = null;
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
    if (k === "escape" || k === "q") { cx.stop_propagation(); return this.close(); }
    if (k === "r") { cx.stop_propagation(); return this.poll(cx); }
    const at = list.findIndex((a) => a.address === this.sel);
    if (k === "enter") { cx.stop_propagation(); if (list[at]) this.go(list[at]); return; }
    if (/^[1-9]$/.test(k)) { cx.stop_propagation(); if (list[Number(k) - 1]) this.go(list[Number(k) - 1]); return; }
    const dir = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" }[k];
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

  card(t, a, index, now) {
    const x = this.rows.get(a.address);
    const s = x && !x.fail ? x : null;
    const live = this.live.get(a.address);
    const machine = machineOf(a.address);
    const on = a.address === this.sel;
    const pic = icon(a.program, 15, t.foreground);
    const title = clean(s?.title) || clean(a.title) || a.program?.name || a.address;
    const where = [a.space_name, /^\d+$/.test(a.tab_name ?? "") ? null : a.tab_name].filter(Boolean).join(" / ");

    // A step logged before the latest instruction belongs to the turn before it.
    const step = s?.doing && (!s.promptAt || s.doing.at >= s.promptAt) ? s.doing : null;
    const said = lead(s?.reply);
    const state = a.status === "working" ? { label: "現在", color: t.working, text: oneLine(live?.msg || step?.intent || step?.tool) || "工作中", at: step?.at }
      : a.status === "blocked" ? { label: "等你", color: t.blocked, text: said || "等你回應" }
      : said ? { label: "結果", color: a.status === "done" ? t.done : t.dim, text: said } : null;

    const asks = (s?.asks?.length ? s.asks : s?.prompt ? [{ text: s.prompt, at: s.promptAt }] : []).slice(-ASKS_SHOWN).reverse();
    const plan = s?.plan?.total ? s.plan : null;
    const phases = (plan?.phases ?? []).filter((p) => p.name);
    const refs = (s?.refs ?? []).map((r) => refView(r, s.repo ?? this.repos.get(a.address) ?? null, this.refs)).filter((r) => !r.missing);
    const alerts = s ? alertsOf(s, a.status, now).filter((al) => al.key !== "ctx") : [];
    const ctx = s ? ctxPct(s) : null;
    const pr = s?.pr?.match(/\/pull\/(\d+)/)?.[1];
    const cwd = home(live?.cwd ?? s?.cwd ?? "");

    const line = (key, label, color, text, right, strong) => h_flex().id(`${key}-${a.address}`).h(19).flex_none().gap(7).items_center().tooltip(text)
      .child(div().w(28).flex_none().text_size(10.5).font_semibold().text_color(color).child(label))
      .child(div().flex_1().min_w(0).truncate().text_color(strong ? t.foreground : t.muted).child(text))
      .when(Boolean(right), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(right)));

    return v_flex().id(`card-${a.address}`).flex_1().min_w(0).p(11).gap(5).rounded(10)
      .bg(t.surface).border_1().border_color(on ? t.accent : t.border)
      .cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click(() => this.go(a))
      .child(h_flex().h(20).flex_none().gap(7).items_center()
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(where || a.program?.name || ""))
        .when(Boolean(machine), (el) => el.child(div().flex_none().px(5).h(16).rounded(4).bg(t.raised).text_size(10).text_color(t.muted).flex().items_center().child(machine)))
        .child(div().flex_1())
        .when(a.since != null, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(span(now - a.since))))
        .child(this.status(t, a))
        .when(index < 9, (el) => el.child(div().flex_none().w(16).h(16).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.dim).flex().items_center().justify_center().child(String(index + 1)))))
      .child(div().id(`title-${a.address}`).flex_none().truncate().text_size(13.5).font_semibold().text_color(t.foreground).tooltip(title).child(title))
      .when(Boolean(state), (el) => el.child(line("now", state.label, state.color, state.text, state.at ? ago(state.at, now) : null, true)))
      .children(asks.map((q, i) => line(`ask${i}`, i === 0 ? "你說" : "更早", i === 0 ? t.accent : t.dim, oneLine(q.text), ago(q.at, now), i === 0)))
      .when(Boolean(plan), (el) => el.child(h_flex().id(`plan-${a.address}`).min_h(19).flex_none().gap(7).items_center()
        .child(div().w(28).flex_none().text_size(10.5).font_semibold().text_color(t.dim).child("任務"))
        .child(div().flex_none().font_semibold().text_color(plan.done === plan.total ? t.done : t.foreground).child(`${plan.done}/${plan.total}`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plan.current ?? (phases.length > 1 ? phases.map((p) => `${p.name} ${p.done}/${p.total}`).join(" · ") : "")))))
      .when(refs.length > 0, (el) => el.child(v_flex().flex_none().mt(2).pt(5).gap(1).border_t(1).border_color(t.border)
        .children(refs.slice(0, REFS_SHOWN).map((r) => this.ref(t, a, r)))
        .when(refs.length > REFS_SHOWN, (el) => el.child(div().h(17).truncate().text_size(10.5).text_color(t.dim)
          .child(`還有 ${refs.length - REFS_SHOWN} 個：${refs.slice(REFS_SHOWN).map((r) => `#${r.n}`).join(" ")}`)))))
      .when(Boolean(x?.fail) || (!x && Boolean(kindOf(a)) && this.at > 0), (el) => el.child(div().text_size(11).text_color(t.dim)
        .child(x?.fail === "nosession" ? "找不到這個 agent 的 session 檔" : "讀不到 session（需要 jq 與 lsof）")))
      .child(div().flex_1())
      .child(h_flex().flex_none().flex_wrap().gap(4).pt(2).items_center()
        .when(Boolean(cwd), (el) => el.child(div().min_w(0).max_w(220).truncate().text_size(10.5).text_color(t.dim).child(cwd)))
        .when(Boolean(pr), (el) => el.child(this.tag(t, `pr-${a.address}`, `#${pr}`, { icon: "pr", color: t.accent, tip: s.pr }).cursor_pointer()
          .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [s.pr]); })))
        .when(ctx >= CTX_SHOW, (el) => el.child(this.tag(t, `ctx-${a.address}`, `ctx ${ctx}%`, { color: ctx >= CTX_WARN ? t.blocked : null, tip: `上下文已用 ${ctx}%` })))
        .when(s?.cost > 0 && !s.unpriced, (el) => el.child(this.tag(t, `cost-${a.address}`, fmtCost(s.cost))))
        .children(alerts.map((al) => this.tag(t, `al-${a.address}-${al.key}`, al.short, { icon: "alert", color: t.blocked, tip: al.detail ? `${al.head}：${al.detail}` : al.head }))));
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const list = order(agents());
    if (!list.some((a) => a.address === this.sel)) this.sel = (list.find((a) => a.focused) ?? list[0])?.address ?? null;
    const width = (this.width ?? 1200) / (settings()?.zoom ?? 1);
    const cols = Math.max(1, Math.min(list.length, width >= 1500 ? 3 : width >= 760 ? 2 : 1));
    const n = { blocked: 0, done: 0, working: 0, idle: 0 };
    for (const a of list) if (a.status in n) n[a.status]++;

    const count = (id, text, color) => div().id(id).flex_none().px(7).h(19).rounded(5).bg(color + "26").text_size(11).font_semibold().text_color(color).flex().items_center().child(text);
    const head = h_flex().flex_none().h(26).gap(8).items_center()
      .child(div().text_size(15).font_bold().child("Agent Board"))
      .child(div().text_size(11.5).text_color(t.dim).child(`${list.length} 個 agent`))
      .when(n.blocked > 0, (el) => el.child(count("n-blocked", `${n.blocked} 等你`, t.blocked)))
      .when(n.done > 0, (el) => el.child(count("n-done", `${n.done} 完成`, t.done)))
      .when(n.working > 0, (el) => el.child(count("n-working", `${n.working} 工作中`, t.working)))
      .child(div().flex_1())
      .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child("hjkl 移動 · Enter 前往 · 1-9 直達 · r 更新 · Esc 關閉"))
      .child(div().text_size(10.5).text_color(t.dim).child(this.at ? `更新 ${clock(this.at)}` : "讀取中…"))
      .child(div().id("board-refresh").flex_none().p(4).rounded(5).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("重新讀取")
        .on_click((_e, cx) => this.poll(cx))
        .child(svg(`${ICON}/refresh.svg`).size(13)));

    const rows = [];
    for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols));
    // Cards of a row stretch to the tallest; a short last row keeps the column width.
    const grid = v_flex().id("board-grid").flex_1().min_h(0).gap(10).pr(6).overflow_y_scrollbar().track_scroll(this.scroll)
      .children(rows.map((r, ri) => div().flex().flex_row().flex_none().gap(10)
        .children([
          ...r.map((a, ci) => this.card(t, a, ri * cols + ci, now)),
          ...Array.from({ length: cols - r.length }, () => div().flex_1().min_w(0)),
        ])));

    return v_flex().id("agent-board").track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx, list, cols))
      .on_size_change((size, cx) => { if (size.width !== this.width) { this.width = size.width; cx.notify(); } })
      .size_full().p(14).gap(10).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(head)
      .child(list.length ? grid : div().flex_1().text_color(t.dim).child("還沒有 agent 回報狀態。"));
  }
}
