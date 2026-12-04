import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIR = join(import.meta.dir, "..", "mods", "status-quota");
const NOW = 1_796_000_000_000;
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const rec = (group, win, pct, reset) => [group, `${win} Limit Remaining`, pct, reset].join("\t");

// Runs a snippet of Python with the status-quota folder importable; HOME is a scratch
// folder, so neither the real agy cache nor the real agy is touched.
function py(code, home = mkdtempSync(join(tmpdir(), "agy-usage-"))) {
  const r = Bun.spawnSync(["python3", "-c", code], {
    env: { ...process.env, HOME: home, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: DIR },
  });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

const parse = (lines) =>
  py(
    `import json
from agy_usage import parse_usage
print(json.dumps(parse_usage(${JSON.stringify(lines.join("\n"))}, ${NOW}), ensure_ascii=False))`,
  );

test("known groups get compact labels, 5h before 7d, in agy's group order", () => {
  const items = parse([
    rec("Gemini Models", "Weekly", "69%", iso(NOW + 100 * HOUR)),
    rec("Gemini Models", "Five Hour", "1%", iso(NOW + 4 * HOUR)),
    rec("Claude and GPT models", "Weekly", "100%", "1970-01-01T00:00:00Z"),
    rec("Claude and GPT models", "Five Hour", "100%", "1970-01-01T00:00:00Z"),
  ]);
  expect(items.map((i) => [i.label, i.remaining, i.used])).toEqual([
    ["5h", 1, 99],
    ["7d", 69, 31],
    ["C/G 5h", 100, 0],
    ["C/G 7d", 100, 0],
  ]);
  expect(items[0].resetsAt).toBe(NOW + 4 * HOUR);
});

test("a window that has not started (reset 1970) reads as unused, not as a countdown", () => {
  const [item] = parse([rec("Gemini Models", "Five Hour", "100%", "1970-01-01T00:00:00Z")]);
  expect(item.resetsAt).toBeNull();
  expect(item.resetText).toBe("未使用");
});

test("an unknown group or window is shown under its own name, after the known ones it follows", () => {
  const items = parse([
    rec("Gemini Models", "Five Hour", "50%", iso(NOW + HOUR)),
    rec("Image models", "Daily", "40%", iso(NOW + HOUR)),
    rec("Image models", "Weekly", "80%", iso(NOW + HOUR)),
  ]);
  expect(items.map((i) => [i.label, i.fullLabel, i.remaining])).toEqual([
    ["5h", "Gemini Models Five Hour", 50],
    ["Image models 7d", "Image models Weekly", 80],
    ["Image models Daily", "Image models Daily", 40],
  ]);
});

test("one bad line is skipped on its own; the others still show", () => {
  const items = parse([
    rec("Gemini Models", "Five Hour", "20%", iso(NOW + HOUR)),
    rec("Gemini Models", "Weekly", "N/A%", iso(NOW + HOUR)), // not a number
    "Gemini Models\tBroken", // too few columns
    rec("Claude and GPT models", "Weekly", "soon", iso(NOW + HOUR)), // neither a percentage nor Disabled
    rec("Claude and GPT models", "Five Hour", "90%", iso(NOW + HOUR)),
  ]);
  expect(items.map((i) => [i.label, i.remaining])).toEqual([
    ["5h", 20],
    ["C/G 5h", 90],
  ]);
});

test("a Disabled bucket is kept as a greyed item with no percentage, not dropped", () => {
  const items = parse([
    rec("Gemini Models", "Five Hour", "20%", iso(NOW + HOUR)),
    rec("Claude and GPT models", "Weekly", "Disabled", "1970-01-01T00:00:00Z"),
    rec("Claude and GPT models", "Five Hour", "disabled", iso(NOW + HOUR)),
  ]);
  expect(items.map((i) => [i.label, i.remaining, i.disabled ?? false, i.resetText])).toEqual([
    ["5h", 20, false, expect.any(String)],
    ["C/G 5h", null, true, "停用"],
    ["C/G 7d", null, true, "停用"],
  ]);
  expect(items[1].used).toBeNull();
  expect(items[1].resetsAt).toBe(NOW + HOUR);
});

test("an unreadable reset time keeps the percentage and shows a dash", () => {
  const [item] = parse([rec("Gemini Models", "Weekly", "33%", "soon")]);
  expect(item.remaining).toBe(33);
  expect(item.resetsAt).toBeNull();
  expect(item.resetText).toBe("—");
});

// --- the agy cache (fetch-quota.py): a hit must not run agy; a manual refresh must ---

function cacheRun({ cache, force = false }) {
  const home = mkdtempSync(join(tmpdir(), "agy-cache-"));
  const dir = join(home, ".cache", "herdr-quota");
  mkdirSync(dir, { recursive: true });
  if (cache) writeFileSync(join(dir, "agy-usage.json"), JSON.stringify(cache));
  return py(
    `import importlib.util, json
spec = importlib.util.spec_from_file_location("fq", ${JSON.stringify(join(DIR, "fetch-quota.py"))})
fq = importlib.util.module_from_spec(spec); spec.loader.exec_module(fq)
runs = []
def fake():
    runs.append(1)
    return {"email": "live@x", "response": ${JSON.stringify(rec("Gemini Models", "Five Hour", "7%", iso(NOW + HOUR)))}}
fq.run_agy_usage = fake
got = fq.fetch_agy_usage(${NOW}, ${force ? "True" : "False"})
print(json.dumps({"runs": len(runs), "got": got}))`,
    home,
  );
}

const reply = (extra) => ({
  ok: true,
  email: "cached@x",
  response: rec("Gemini Models", "Five Hour", "55%", iso(NOW + HOUR)),
  ...extra,
});

test("a fresh cached reply is used without running agy", () => {
  const r = cacheRun({ cache: reply({ at: NOW - 60_000 }) });
  expect(r.runs).toBe(0);
  expect(r.got[0]).toBe("cached@x");
  expect(r.got[1][0].remaining).toBe(55);
});

test("a cached reply older than 5 minutes runs agy again", () => {
  const r = cacheRun({ cache: reply({ at: NOW - 301_000 }) });
  expect(r.runs).toBe(1);
  expect(r.got[0]).toBe("live@x");
});

test("a manual refresh (force) ignores a fresh cache", () => {
  const r = cacheRun({ cache: reply({ at: NOW - 1000 }), force: true });
  expect(r.runs).toBe(1);
  expect(r.got[1][0].remaining).toBe(7);
});

test("a failed run is remembered for 10 minutes, so a broken agy is not retried each refresh", () => {
  const recent = cacheRun({ cache: { ok: false, at: NOW - 540_000 } });
  expect(recent.runs).toBe(0);
  expect(recent.got).toBeNull();
  const old = cacheRun({ cache: { ok: false, at: NOW - 601_000 } });
  expect(old.runs).toBe(1);
});
