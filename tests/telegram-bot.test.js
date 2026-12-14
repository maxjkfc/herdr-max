import { expect, test } from "bun:test";
import { CONFIRM_TTL_MS, Pending, authorized, parseAllow, parseCommand, splitTarget, tail, transitions } from "../scripts/telegram-bot/lib.js";

test("commands parse with a bot suffix and keep multi-line arguments", () => {
  expect(parseCommand("/read@my_bot t1 50")).toEqual({ cmd: "read", rest: "t1 50" });
  expect(parseCommand("/send t1 a\n  b")).toEqual({ cmd: "send", rest: "t1 a\n  b" });
  expect(parseCommand("hello")).toBeNull();
  expect(splitTarget("t1 -rf  x")).toEqual({ terminal: "t1", text: "-rf  x" });
  expect(splitTarget("t1")).toEqual({ terminal: "t1", text: "" });
});

test("only allowed users in a private chat are authorized", () => {
  const allow = parseAllow("11, x, 22");
  expect([...allow]).toEqual([11, 22]);
  expect(authorized(allow, { id: 11 }, { type: "private" })).toBe(true);
  expect(authorized(allow, { id: 11 }, { type: "group" })).toBe(false);
  expect(authorized(allow, { id: 33 }, { type: "private" })).toBe(false);
  expect(authorized(parseAllow(""), { id: 11 }, { type: "private" })).toBe(false);
});

test("notifies on blocked and on working→done, not on first sight or no status", () => {
  const a = (address, status) => ({ address, status });
  const prev = [a("t1", "working"), a("t2", "working"), a("t3", "done"), a("t4", undefined)];
  const next = [a("t1", "done"), a("t2", "blocked"), a("t3", "idle"), a("t4", "done"), a("t5", "blocked")];
  expect(transitions(prev, next).map((e) => `${e.kind}:${e.terminal.address}`)).toEqual(["done:t1", "blocked:t2"]);
  expect(transitions([a("t1", "blocked")], [a("t1", "blocked")])).toEqual([]);
});

test("a confirm is single-use, owner-only and expires", () => {
  let now = 0;
  const p = new Pending(() => now);
  const id = p.add(11, "t1", "hi");
  expect(p.take(id, 22)).toBeNull();
  expect(p.take(id, 11)).toBeNull(); // the wrong user's attempt already consumed it
  const id2 = p.add(11, "t1", "hi");
  expect(p.take(id2, 11)).toMatchObject({ terminal: "t1", text: "hi" });
  expect(p.take(id2, 11)).toBeNull();
  const id3 = p.add(11, "t1", "hi");
  now = CONFIRM_TTL_MS + 1;
  expect(p.take(id3, 11)).toBeNull();
});

test("long output keeps its end", () => {
  expect(tail("a".repeat(10) + "END", 5)).toBe("…aaEND");
});
