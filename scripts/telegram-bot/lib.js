// Pure logic of the Telegram bot: no I/O, so tests can load it.

export const MAX_TEXT = 3500; // Telegram caps a message at 4096; leave room for the <pre> wrapper
export const CONFIRM_TTL_MS = 120_000;

export const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// "/read@my_bot t1 50" → { cmd: "read", rest: "t1 50" }; null when it is not a command.
export function parseCommand(text) {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(String(text ?? "").trim());
  return m ? { cmd: m[1].toLowerCase(), rest: (m[2] ?? "").trim() } : null;
}

// "t1 some text" → { terminal: "t1", text: "some text" }; text keeps its inner spacing and newlines.
export function splitTarget(rest) {
  const m = /^(\S+)(?:\s+([\s\S]+))?$/.exec(rest);
  return m ? { terminal: m[1], text: m[2] ?? "" } : { terminal: "", text: "" };
}

// Allowed senders: a comma-separated list of numeric Telegram user ids. Empty list allows nobody.
export function parseAllow(raw) {
  return new Set(String(raw ?? "").split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number));
}

// Only a private chat with an allowed user; groups and other users are ignored entirely.
export const authorized = (allow, from, chat) => Boolean(from && chat && chat.type === "private" && allow.has(from.id));

export function formatAgents(terminals) {
  if (!terminals.length) return "沒有執行中的 terminal";
  return terminals
    .map((t) => `${t.address}  ${t.status ?? "-"}  ${t.agent ?? "shell"}  ${t.where ?? t.cwd ?? ""}`)
    .join("\n");
}

// Keeps the tail: the end of a screen is what you want to see.
export function tail(text, max = MAX_TEXT) {
  const s = String(text ?? "").replace(/\s+$/, "");
  return s.length <= max ? s : `…${s.slice(s.length - max)}`;
}

// Notifications between two `hc ls` snapshots (arrays of { address, status, agent, where }): a terminal that
// becomes blocked, or finishes a turn (working → done). Terminals without a status or new ones stay quiet.
export function transitions(prev, next) {
  const before = new Map(prev.map((t) => [t.address, t.status]));
  const out = [];
  for (const t of next) {
    const was = before.get(t.address);
    if (!t.status || !was || was === t.status) continue;
    if (t.status === "blocked") out.push({ kind: "blocked", terminal: t });
    else if (t.status === "done" && was === "working") out.push({ kind: "done", terminal: t });
  }
  return out;
}

export const describe = ({ kind, terminal: t }) =>
  `${kind === "blocked" ? "⏸ 等你處理" : "✅ 完成"} · ${t.address} · ${t.agent ?? "shell"} · ${t.where ?? t.cwd ?? ""}`;

// A /send waits for a button press: id → { userId, terminal, text, at }.
export class Pending {
  constructor(now = Date.now) { this.now = now; this.items = new Map(); this.seq = 0; }
  add(userId, terminal, text) {
    for (const [k, v] of this.items) if (this.now() - v.at > CONFIRM_TTL_MS) this.items.delete(k);
    const id = String(++this.seq);
    this.items.set(id, { userId, terminal, text, at: this.now() });
    return id;
  }
  // Removes and returns the entry only for its own user and while it is fresh.
  take(id, userId) {
    const v = this.items.get(id);
    if (!v) return null;
    this.items.delete(id);
    return v.userId === userId && this.now() - v.at <= CONFIRM_TTL_MS ? v : null;
  }
}
