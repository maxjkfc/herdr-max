import { describe, expect, test } from "bun:test";
import { FRESH_MS, SETTLED_MS, assign, clean, focus, layout, lead, loungeHeight, move, paras, parseRefs, prune, refView, refsQuery, restFit, seats, slugOf, span, step, toolChip, walkFit, wanted } from "../mods/agent-board/logic.js";

test("seats: by Space, then by terminal number; a state change moves nobody", () => {
  const list = [
    { address: "t12", space_name: "wp-ops", status: "idle" },
    { address: "ody/t3", space_name: "wp-ops", status: "working" },
    { address: "t7", space_name: "herdr-max", status: "idle" },
    { address: "t2", space_name: "wp-ops", status: "blocked" },
  ];
  const before = seats(list).map((a) => a.address);
  expect(before).toEqual(["t7", "ody/t3", "t2", "t12"]);
  expect(seats(list.map((a) => ({ ...a, status: "done" }))).map((a) => a.address)).toEqual(before);
});

describe("assign", () => {
  const many = Array.from({ length: 16 }, (_, i) => (i % 2 ? `ody/t${i}` : `t${i}`));
  test("no two agents are the same character while the cast lasts", () => {
    expect([...assign(new Map(), many.slice(0, 12), 12).values()].sort((x, y) => x - y)).toEqual([...Array(12).keys()]);
  });
  test("more agents than characters: everyone still gets one of the cast", () => {
    const got = [...assign(new Map(), many, 12).values()];
    expect(got.length).toBe(16);
    expect(got.every((n) => n >= 0 && n < 12)).toBe(true);
    expect(new Set(got.slice(0, 12)).size).toBe(12);
  });
  test("an agent keeps its character when others come and go", () => {
    const first = assign(new Map(), many.slice(0, 6), 12);
    const later = assign(first, [...many.slice(8), ...many.slice(0, 6)], 12);
    for (const a of many.slice(0, 6)) expect(later.get(a)).toBe(first.get(a));
    expect(assign(new Map(), ["t7"], 12).get("t7")).toBe(assign(new Map(), ["t7"], 12).get("t7"));
  });
});

test("paras: plain lines without blanks or Markdown marks, cut with an ellipsis", () => {
  expect(paras("## 結果\n\n- **已合併** `main`\n\n  下一段")).toEqual(["結果", "- 已合併 main", "下一段"]);
  expect(paras("a\nb\nc\nd", 2)).toEqual(["a", "b", "…"]);
  expect(paras("| 項目 | 現況 |\n|---|:--|\n| WAF 規則 | 沒有 |\n- 不是表格 | 的一行\n| 12-20 | 被截斷的…")).toEqual(["項目 · 現況", "WAF 規則 · 沒有", "- 不是表格 | 的一行", "12-20 · 被截斷的…"]);
  expect(paras('PR [#78](https://github.com/o/r/pull/78) 已更新\n<img src="/tmp/a.png" alt="畫面" width="100%">\n完成')).toEqual(["PR #78 已更新", "完成"]);
  expect(paras(null)).toEqual([]);
});

describe("layout", () => {
  test("a few agents in a big room are drawn large, in full rows", () => {
    const ten = layout(10, 2300, 1700);
    expect(ten.cols).toBe(5);
    expect(ten.scale).toBeCloseTo((2300 - 40) / (5 * 176));
    expect(layout(1, 2300, 1700)).toEqual({ cols: 1, scale: 3.2 });
  });
  test("the room's height limits the size; of equal sizes the rows without empty places win", () => {
    // 3, 4 or 5 columns all make two rows of the same height: 3 + 3 rather than 5 + 1.
    const { cols, scale } = layout(6, 1200, 660);
    expect(cols).toBe(3);
    expect(scale).toBeCloseTo((660 - 10) / (2 * 284));
  });
  test("too many for the room: full-size seats, as many columns as fit, and the floor scrolls", () => {
    expect(layout(40, 800, 500)).toEqual({ cols: 4, scale: 1 });
    expect(layout(3, 100, 100)).toEqual({ cols: 1, scale: 1 });
  });
});

test("loungeHeight: the spare height below the desks, capped, narrower rooms get less, too little gets none", () => {
  expect(loungeHeight(2300, 700, 5)).toBe(380);
  expect(loungeHeight(2300, 150, 5)).toBe(138);
  expect(loungeHeight(700, 700, 5)).toBe(140);
  expect(loungeHeight(2300, 100, 5)).toBe(0);
  expect(loungeHeight(400, 700, 5)).toBe(0);
});

describe("restFit", () => {
  test("a few people are drawn as large as the lounge allows, in one row", () => {
    expect(restFit(3, 900, 300)).toEqual({ size: 250, perRow: 3, shown: 3 });
  });
  test("more people take a second row when that draws them larger", () => {
    expect(restFit(3, 300, 300)).toEqual({ size: 116, perRow: 2, shown: 3 });
    // One row of 8 would be 62 wide each; two rows of 4 are limited by the height instead.
    expect(restFit(8, 600, 300)).toEqual({ size: 116, perRow: 4, shown: 8 });
  });
  test("too many for the lounge: the smallest size, and only those that fit", () => {
    expect(restFit(40, 400, 120)).toEqual({ size: 64, perRow: 5, shown: 5 });
    expect(restFit(0, 400, 120)).toEqual({ size: 0, perRow: 0, shown: 0 });
  });
});

test("toolChip: the tool and what it works on, a path as its file name", () => {
  expect(toolChip("edit", "/code/x/src/main.js")).toBe("edit main.js");
  expect(toolChip("read", "local://7.log:1-175")).toBe("read 7.log:1-175");
  expect(toolChip("bash", "cd app && bun test tests/agent-board.test.js")).toBe("bash cd app && bun test tests…");
  expect(toolChip("todo", "")).toBe("todo");
  expect(toolChip(null, "x")).toBeNull();
});

describe("walkFit", () => {
  test("one walker has the whole floor, as tall as the height allows", () => {
    const fit = walkFit(1, 1200, 200);
    expect(fit.size).toBe(139);
    expect(fit.stretches).toEqual([[0, 1200 - fit.wide]]);
    expect(fit.lift).toBe(19);
  });
  test("several: each walks its share and half of each neighbor's, inside the floor", () => {
    const fit = walkFit(4, 1200, 200);
    expect(fit.shown).toBe(4);
    expect(fit.stretches).toEqual([[0, 450 - fit.wide], [150, 750 - fit.wide], [450, 1050 - fit.wide], [750, 1200 - fit.wide]]);
  });
  test("many: smaller, never under the smallest, and only those the floor holds", () => {
    expect(walkFit(12, 600, 200).size).toBe(62);
    const fit = walkFit(40, 600, 200);
    expect(fit.size).toBe(56);
    expect(fit.shown).toBe(15);
    for (const [from, to] of fit.stretches) expect(from >= 0 && to >= from && to <= 600 - fit.wide).toBe(true);
  });
  test("nobody, or no floor", () => {
    expect(walkFit(0, 600, 200).shown).toBe(0);
    expect(walkFit(3, 0, 200).shown).toBe(0);
  });
});

describe("step", () => {
  // 5 desks in 2 columns: rows [0 1] [2 3] [4]; then 3 people in the lounge: 5 6 7.
  test("moves among the desks as in a grid", () => {
    expect(step(0, "right", 2, 5, 3)).toBe(1);
    expect(step(0, "down", 2, 5, 3)).toBe(2);
    expect(step(3, "down", 2, 5, 3)).toBe(4);
  });
  test("down from the last row of desks goes to the lounge, up from it to the last desk", () => {
    expect(step(4, "down", 2, 5, 3)).toBe(5);
    expect(step(6, "up", 2, 5, 3)).toBe(4);
  });
  test("walks along the lounge and stops at its ends", () => {
    expect(step(5, "right", 2, 5, 3)).toBe(6);
    expect(step(7, "right", 2, 5, 3)).toBe(7);
    expect(step(5, "left", 2, 5, 3)).toBe(5);
    expect(step(6, "down", 2, 5, 3)).toBe(6);
  });
  test("everybody in the lounge, nobody at all, and no lounge", () => {
    expect(step(0, "up", 3, 0, 2)).toBe(0);
    expect(step(0, "right", 3, 0, 2)).toBe(1);
    expect(step(0, "down", 3, 0, 0)).toBe(-1);
    expect(step(4, "down", 2, 5, 0)).toBe(4);
  });
});

describe("move", () => {
  // 5 cards in 2 columns: rows [0 1] [2 3] [4].
  test("steps within the grid", () => {
    expect(move(0, "right", 2, 5)).toBe(1);
    expect(move(1, "down", 2, 5)).toBe(3);
    expect(move(3, "up", 2, 5)).toBe(1);
    expect(move(2, "left", 2, 5)).toBe(1);
  });
  test("stays at an edge", () => {
    expect(move(0, "left", 2, 5)).toBe(0);
    expect(move(1, "up", 2, 5)).toBe(1);
    expect(move(4, "right", 2, 5)).toBe(4);
    expect(move(4, "down", 2, 5)).toBe(4);
  });
  test("down from above a short last row lands on the last card", () => {
    expect(move(3, "down", 2, 5)).toBe(4);
  });
  test("nothing selected starts at the first card; no cards is -1", () => {
    expect(move(-1, "down", 2, 5)).toBe(2);
    expect(move(0, "down", 2, 0)).toBe(-1);
  });
});

test("clean drops omp's mark, spinner and icon, and keeps a title that starts with a letter", () => {
  expect(clean("π: \u{f056e} HERDR: Track omp tasks")).toBe("HERDR: Track omp tasks");
  expect(clean("π ⠸ \u{f012a} CF: Review PR")).toBe("CF: Review PR");
  expect(clean("\uf41b 2538: 接手 issue")).toBe("2538: 接手 issue");
  expect(clean("πr² 計算")).toBe("πr² 計算");
  expect(clean(null)).toBe("");
});

test("lead is the first paragraph as one plain line", () => {
  expect(lead("## 結果\n\n- **已合併** `main`\n- 第二點\n\n下一段")).toBe("結果");
  expect(lead("\n\n已完成：\n1. 合併 PR\n2. 部署")).toBe("已完成： 合併 PR 部署");
  expect(lead(null)).toBe("");
});

test("span and slugOf", () => {
  expect([span(20000), span(12 * 60000), span(3 * 3600000), span(50 * 3600000)]).toEqual(["<1m", "12m", "3h", "2d"]);
  expect(slugOf("git@github.com:o/r.git")).toBe("o/r");
  expect(slugOf("https://github.com/o/r.name\n")).toBe("o/r.name");
  expect(slugOf("git@gitlab.com:o/r.git")).toBeNull();
});

describe("focus", () => {
  const view = (n, state, act, title = `Title ${n}`) => ({ n, state, act, title });
  const asks = (...texts) => texts.map((text) => ({ text }));
  test("the newest open issue or PR the session opened, not the merged one above it nor its old title", () => {
    const views = [view(2633, "merged", null), view(2571, "merged", "merge"), view(2564, "open", "create"), view(2615, "open", "create")];
    expect(focus(asks("我想要一個統計頁面，看得到每個計劃耗費多少額度", "合併了"), views, "DMCA: Check worker queue"))
      .toEqual({ kind: "ref", ref: views[2], text: "Title 2564" });
  });
  test("an open one the session only looked at counts when one of your last two instructions names it", () => {
    const views = [view(977, "open", null), view(2642, "open", null)];
    expect(focus(asks("先看 #2642", "好", "繼續"), views, "T").kind).toBe("ask");
    expect(focus(asks("先看#2642跟 abc#977", "好"), views, "T").ref.n).toBe(2642);
  });
  test("one without a GitHub title yet is passed over", () => {
    expect(focus(asks("接手這張 issue 並整理成可以動手的計畫，先不要改檔"), [view(54, "open", "create", null)], "T"))
      .toEqual({ kind: "ask", text: "接手這張 issue 並整理成可以動手的計畫，先不要改檔" });
  });
  test("no such issue: your latest instruction with something to it, a relayed one without hc's tag", () => {
    expect(focus(asks("幫我看目前封存預檢的時間都花多久，都在哪裡比較久，列成表", "好，繼續", "合併了"), [], "T").text)
      .toBe("幫我看目前封存預檢的時間都花多久，都在哪裡比較久，列成表");
    expect(focus(asks('<hc from="t1 boss" reach="hc send t1">查 wp-ops 的 Cloudflare 額度最近一週用了多少</hc>'), [], "T").text)
      .toBe("查 wp-ops 的 Cloudflare 額度最近一週用了多少");
  });
  test("only short instructions: the longest of the last five; nothing to go on: the session's title", () => {
    expect(focus(asks("go clean", "還有什麼空間可以清理的", "清"), [], "GOCLR: Run go clean")).toEqual({ kind: "ask", text: "還有什麼空間可以清理的" });
    expect(focus(asks("好", "繼續"), [], "GOCLR: Run go clean")).toEqual({ kind: "title", text: "GOCLR: Run go clean" });
    expect(focus(null, null, "T")).toEqual({ kind: "title", text: "T" });
  });
});

describe("refView", () => {
  const cache = { "o/r#1": { title: "Fix login", state: "merged", kind: "pr", at: 1 }, "o/r#2": { missing: true, at: 1 } };
  test("GitHub's state wins over what the session did; the title and kind come from GitHub", () => {
    expect(refView({ n: 1, kind: "issue", act: "create" }, "o/r", cache)).toEqual({
      n: 1, kind: "pr", act: "create", title: "Fix login", state: "merged", did: "這裡開的", missing: false, url: "https://github.com/o/r/pull/1",
    });
  });
  test("without an answer the session's own action gives the state", () => {
    expect(refView({ n: 9, kind: "issue", act: "close", repo: "x/y" }, "o/r", cache)).toMatchObject({ title: null, state: "closed", url: "https://github.com/x/y/issues/9" });
    expect(refView({ n: 9 }, null, cache)).toMatchObject({ state: null, did: null, url: null });
  });
  test("a number GitHub doesn't know is marked missing", () => {
    expect(refView({ n: 2 }, "o/r", cache).missing).toBe(true);
  });
});

describe("wanted", () => {
  const now = 100 * 3600000;
  const cards = [
    { on: null, cwd: "/a", repo: "o/r", refs: [{ n: 1 }, { n: 2 }, { n: 3, repo: "x/y" }, { n: 4 }] },
    { on: "vps", cwd: "/b", repo: "o/r", refs: [{ n: 1 }, { n: 5 }] },
    { on: "vps", cwd: "/c", repo: null, refs: [{ n: 6 }] },
    { on: null, cwd: "/d", repo: "bad repo", refs: [{ n: 7 }] },
  ];
  test("groups by machine and repo, asks each ref once, skips refs without a usable repo", () => {
    expect(wanted(cards, {}, now).map((g) => [g.on, g.cwd, g.repo, g.numbers])).toEqual([
      [null, "/a", "o/r", [1, 2, 4]],
      [null, "/a", "x/y", [3]],
      ["vps", "/b", "o/r", [5]],
    ]);
  });
  test("an open one is asked again after 10 minutes, a settled or missing one after 6 hours", () => {
    const cache = {
      "o/r#1": { state: "open", at: now - FRESH_MS + 1 },
      "o/r#2": { state: "open", at: now - FRESH_MS - 1 },
      "x/y#3": { state: "merged", at: now - SETTLED_MS + 1 },
      "o/r#4": { missing: true, at: now - SETTLED_MS - 1 },
      "o/r#5": { state: "closed", at: now - FRESH_MS - 1 },
    };
    expect(wanted(cards, cache, now).map((g) => [g.repo, g.numbers])).toEqual([["o/r", [2, 4]]]);
  });
  test("more than 40 numbers of a repo go to further queries", () => {
    const many = [{ on: null, cwd: "/a", repo: "o/r", refs: Array.from({ length: 45 }, (_, i) => ({ n: i + 1 })) }];
    expect(wanted(many, {}, now).map((g) => g.numbers.length)).toEqual([40, 5]);
  });
});

test("refsQuery and parseRefs: one query for several numbers; a number that is neither is missing", () => {
  const q = refsQuery("o/r", [1, 2]);
  expect(q).toContain('repository(owner: "o", name: "r")');
  expect(q).toContain("n1: issueOrPullRequest(number: 1)");
  expect(q).toContain("n2: issueOrPullRequest(number: 2)");
  const reply = JSON.stringify({ data: { repository: { n1: { __typename: "PullRequest", title: "T", state: "MERGED" }, n2: null } }, errors: [{ message: "Could not resolve" }] });
  expect(parseRefs(reply, "o/r", [1, 2], 5)).toEqual({ "o/r#1": { title: "T", state: "merged", kind: "pr", at: 5 }, "o/r#2": { missing: true, at: 5 } });
});

test("parseRefs: no answer at all is null, so the lookup is retried later instead of cached", () => {
  expect(parseRefs("", "o/r", [1], 5)).toBeNull();
  expect(parseRefs('{"data":{"repository":null}}', "o/r", [1], 5)).toBeNull();
});

test("prune drops answers older than two weeks and keeps the newest up to the cap", () => {
  const day = 86400000, now = 30 * day;
  expect(Object.keys(prune({ old: { at: now - 15 * day }, a: { at: now - day }, b: { at: now - 2 * day }, c: { at: now } }, now, 2))).toEqual(["c", "a"]);
});
