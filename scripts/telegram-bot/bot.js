#!/usr/bin/env bun
// Telegram front for herdr-core (`hc`): list agents, read a screen, send text after a button confirm, and a
// message when an agent gets blocked or finishes. Long-polls Telegram (outbound only, no open port).
//
// Settings (env, or KEY=VALUE lines in ~/.config/herdr-max/telegram.env, which must not be group/world readable):
//   HERDR_TG_TOKEN  bot token from @BotFather
//   HERDR_TG_ALLOW  comma-separated numeric Telegram user ids; only these, only in a private chat
//   HC_BIN          hc binary (default: hc)

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { CONFIRM_TTL_MS, Pending, authorized, describe, escapeHtml, formatAgents, parseAllow, parseCommand, splitTarget, tail, transitions } from "./lib.js";

const ENV_FILE = `${homedir()}/.config/herdr-max/telegram.env`;
const POLL_MS = 10_000;

function loadEnv() {
  const env = { ...process.env };
  try {
    if (statSync(ENV_FILE).mode & 0o077) throw new Error(`${ENV_FILE} must be chmod 600`);
    for (const line of readFileSync(ENV_FILE, "utf8").split("\n")) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
    }
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return env;
}

const env = loadEnv();
const TOKEN = env.HERDR_TG_TOKEN;
const ALLOW = parseAllow(env.HERDR_TG_ALLOW);
const HC = env.HC_BIN || "hc";
if (!TOKEN || ALLOW.size === 0) {
  console.error("HERDR_TG_TOKEN and HERDR_TG_ALLOW (numeric user ids) are required");
  process.exit(1);
}

async function hc(args, timeoutMs = 20_000) {
  const p = Bun.spawn([HC, ...args], { stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), timeoutMs);
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  clearTimeout(timer);
  if (code !== 0) throw new Error((err || out).trim().split("\n").pop() || `hc exit ${code}`);
  return out;
}

const terminals = async () => JSON.parse(await hc(["ls", "--json"])).terminals ?? [];

async function tg(method, body, signal) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}

const say = (chat_id, text, extra = {}) => tg("sendMessage", { chat_id, text, parse_mode: "HTML", ...extra });
const pre = (s) => `<pre>${escapeHtml(tail(s) || "(空)")}</pre>`;
const pending = new Pending();

const HELP = [
  "/agents — 列出 terminal 與狀態",
  "/read &lt;t&gt; [行數] — 讀畫面（預設 40 行歷史）",
  "/send &lt;t&gt; &lt;文字&gt; — 送文字並按 Enter（要按鈕確認）",
  "blocked / 完成時會自動通知",
].join("\n");

// The terminal must be one `hc ls` lists right now; anything else (flags, other machines' typos) is refused.
async function resolveTerminal(name) {
  const list = await terminals();
  return list.find((t) => t.address === name) ?? null;
}

async function handleMessage(msg) {
  const cmd = parseCommand(msg.text);
  const chat = msg.chat.id;
  if (!cmd) return;
  try {
    if (cmd.cmd === "start" || cmd.cmd === "help") return void (await say(chat, HELP));
    if (cmd.cmd === "agents") return void (await say(chat, pre(formatAgents(await terminals()))));
    if (cmd.cmd === "read") {
      const [name, n] = cmd.rest.split(/\s+/);
      const t = await resolveTerminal(name);
      if (!t) return void (await say(chat, "找不到這個 terminal，先 /agents"));
      const lines = Math.min(500, Math.max(0, Number.parseInt(n ?? "40", 10) || 40));
      return void (await say(chat, pre(await hc(["read", "--lines", String(lines), t.address]))));
    }
    if (cmd.cmd === "send") {
      const { terminal, text } = splitTarget(cmd.rest);
      const t = terminal && (await resolveTerminal(terminal));
      if (!t || !text) return void (await say(chat, "用法：/send &lt;t&gt; &lt;文字&gt;（terminal 要在 /agents 裡）"));
      const id = pending.add(msg.from.id, t.address, text);
      return void (await say(chat, `送到 <b>${escapeHtml(t.address)}</b>（${escapeHtml(t.agent ?? "shell")}，${escapeHtml(t.status ?? "-")}）？\n${pre(text)}`, {
        reply_markup: { inline_keyboard: [[{ text: "確定送出", callback_data: `ok:${id}` }, { text: "取消", callback_data: `no:${id}` }]] },
      }));
    }
    await say(chat, HELP);
  } catch (e) {
    await say(chat, `失敗：${escapeHtml(e.message)}`);
  }
}

async function handleCallback(cb) {
  const [verb, id] = String(cb.data ?? "").split(":");
  const chat = cb.message?.chat.id;
  const edit = (text) => tg("editMessageText", { chat_id: chat, message_id: cb.message.message_id, text, parse_mode: "HTML" });
  const job = pending.take(id, cb.from.id);
  await tg("answerCallbackQuery", { callback_query_id: cb.id });
  if (!job) return void (await edit(`已過期或無效（${CONFIRM_TTL_MS / 60000} 分鐘內有效）`));
  if (verb !== "ok") return void (await edit("已取消"));
  try {
    // `--` keeps text starting with "-" from being read as an option; no --force: a blocked dialog is not answered blindly.
    await hc(["send", "--json", "--", job.terminal, job.text]);
    await edit(`已送到 <b>${escapeHtml(job.terminal)}</b>`);
  } catch (e) {
    await edit(`送出失敗：${escapeHtml(e.message)}`);
  }
}

async function pollUpdates() {
  let offset = 0;
  for (;;) {
    try {
      const updates = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "callback_query"] }, AbortSignal.timeout(45_000));
      for (const u of updates) {
        offset = u.update_id + 1;
        const m = u.message, cb = u.callback_query;
        if (m && authorized(ALLOW, m.from, m.chat)) await handleMessage(m);
        else if (cb && authorized(ALLOW, cb.from, cb.message?.chat)) await handleCallback(cb);
      }
    } catch (e) {
      console.error(new Date().toISOString(), "poll:", e.message);
      await Bun.sleep(5000);
    }
  }
}

async function watchStatus() {
  let prev = null;
  for (;;) {
    try {
      const next = await terminals();
      if (prev) for (const ev of transitions(prev, next)) for (const id of ALLOW) await say(id, escapeHtml(describe(ev))).catch((e) => console.error("notify:", e.message));
      prev = next;
    } catch (e) {
      console.error(new Date().toISOString(), "watch:", e.message);
    }
    await Bun.sleep(POLL_MS);
  }
}

console.log(`telegram bot up; ${ALLOW.size} allowed user(s)`);
await Promise.all([pollUpdates(), watchStatus()]);
