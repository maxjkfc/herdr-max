import { describe, expect, test } from "bun:test";
import { FRESH_MS, SETTLED_MS, clean, lead, move, order, parseRefs, prune, refView, refsQuery, slugOf, span, wanted } from "../mods/agent-board/logic.js";

test("order: needs you, done, working, idle; the most recent first within a state", () => {
  const list = [
    { address: "idle", status: "idle", seq: 9 },
    { address: "work-old", status: "working", seq: 1 },
    { address: "done", status: "done", seq: 2 },
    { address: "work-new", status: "working", seq: 5 },
    { address: "blocked", status: "blocked", seq: 0 },
  ];
  expect(order(list).map((a) => a.address)).toEqual(["blocked", "done", "work-new", "work-old", "idle"]);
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

describe("refView", () => {
  const cache = { "o/r#1": { title: "Fix login", state: "merged", kind: "pr", at: 1 }, "o/r#2": { missing: true, at: 1 } };
  test("GitHub's state wins over what the session did; the title and kind come from GitHub", () => {
    expect(refView({ n: 1, kind: "issue", act: "create" }, "o/r", cache)).toEqual({
      n: 1, kind: "pr", title: "Fix login", state: "merged", did: "這裡開的", missing: false, url: "https://github.com/o/r/pull/1",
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
