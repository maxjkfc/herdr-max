#!/usr/bin/env python3
import concurrent.futures
import datetime
import glob
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request

HOME = os.path.expanduser("~")
CACHE_PATH = os.path.join(HOME, ".cache", "herdr-quota", "status-quota.json")
OMP_DB = os.path.join(HOME, ".omp", "agent", "agent.db")
TTL_SEC = 120


def iso_to_ms(val):
    if not val:
        return None
    if isinstance(val, (int, float)):
        return int(val * 1000) if val < 1e12 else int(val)
    try:
        s = str(val).strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return int(datetime.datetime.fromisoformat(s).timestamp() * 1000)
    except Exception:
        return None


def fmt_countdown(resets_ms, now_ms):
    if not resets_ms or resets_ms <= now_ms:
        return "已重置"
    sec = int((resets_ms - now_ms) / 1000)
    d, rem = divmod(sec, 86400)
    h, rem = divmod(rem, 3600)
    m = rem // 60
    dt = datetime.datetime.fromtimestamp(resets_ms / 1000)
    clock = dt.strftime("%m/%d %H:%M") if d > 0 else dt.strftime("%H:%M")
    if d > 0:
        return f"{d}d {h}h ({clock})"
    if h > 0:
        return f"{h}h {m}m ({clock})"
    return f"{max(1, m)}m ({clock})"


def query_omp_db():
    if not os.path.exists(OMP_DB):
        return {}
    try:
        conn = sqlite3.connect(f"file:{OMP_DB}?mode=ro", uri=True, timeout=2)
        cur = conn.cursor()
        cur.execute(
            """
            SELECT u.provider, u.email, u.label, u.window_label, u.used_fraction, u.resets_at, u.recorded_at
            FROM usage_history u
            JOIN (
                SELECT provider, COALESCE(email, '') AS em, MAX(recorded_at) AS max_rec
                FROM usage_history
                GROUP BY provider, COALESCE(email, '')
            ) latest
              ON u.provider = latest.provider
             AND COALESCE(u.email, '') = latest.em
             AND u.recorded_at = latest.max_rec
            """
        )
        out = {}
        for prov, email, label, win, used_frac, resets_at, rec_at in cur.fetchall():
            out.setdefault((prov, email or ""), []).append(
                {
                    "label": label,
                    "window": win,
                    "used_fraction": float(used_frac or 0.0),
                    "resets_at": int(resets_at) if resets_at else None,
                    "recorded_at": int(rec_at) if rec_at else 0,
                }
            )
        conn.close()
        return out
    except Exception:
        return {}


def fetch_claude(now_ms, omp_rows):
    token = None
    plan = None
    try:
        raw = subprocess.check_output(
            ["security", "find-generic-password", "-s", "Claude Code-credentials", "-w"],
            stderr=subprocess.DEVNULL,
            timeout=3,
        ).decode("utf-8")
        oauth = json.loads(raw).get("claudeAiOauth") or {}
        token = oauth.get("accessToken")
        plan = oauth.get("subscriptionType")
    except Exception:
        pass

    if not token:
        try:
            with open(os.path.join(HOME, ".claude", ".credentials.json"), "r", encoding="utf-8") as f:
                oauth = json.load(f).get("claudeAiOauth") or {}
                token = oauth.get("accessToken")
                plan = oauth.get("subscriptionType")
        except Exception:
            pass

    if token:
        try:
            req = urllib.request.Request(
                "https://api.anthropic.com/api/oauth/usage",
                headers={
                    "Authorization": f"Bearer {token}",
                    "anthropic-beta": "oauth-2025-04-20",
                    "User-Agent": "herdr-status-quota/1.0",
                },
            )
            with urllib.request.urlopen(req, timeout=6) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            items = []
            for label, full_label, key in [("5h", "Claude 5h", "five_hour"), ("7d", "Claude 7d", "seven_day")]:
                w = data.get(key)
                if not w:
                    continue
                used = float(w.get("utilization") or 0.0)
                resets_ms = iso_to_ms(w.get("resets_at"))
                if resets_ms and resets_ms <= now_ms:
                    used = 0.0
                rem = max(0, min(100, round(100.0 - used)))
                items.append(
                    {
                        "label": label,
                        "fullLabel": full_label,
                        "remaining": rem,
                        "used": round(used),
                        "resetsAt": resets_ms,
                        "resetText": fmt_countdown(resets_ms, now_ms),
                    }
                )
            if items:
                acct = next((em.split("@")[0] for (p, em) in omp_rows if p == "anthropic" and em), "")
                return {
                    "id": "claude",
                    "name": f"Claude ({plan})" if plan else "Claude",
                    "account": acct,
                    "icon": "icons/claude.svg",
                    "items": items,
                }
        except Exception:
            pass

    # Fallback to omp agent.db anthropic rows
    for (prov, email), rows in omp_rows.items():
        if prov != "anthropic":
            continue
        items = []
        for r in rows:
            if "Fable" in (r["label"] or ""):
                continue
            lbl = "5h" if "5" in (r["window"] or r["label"] or "") else "7d"
            resets_ms = r["resets_at"]
            used = r["used_fraction"] * 100.0
            if resets_ms and resets_ms <= now_ms:
                used = 0.0
            rem = max(0, min(100, round(100.0 - used)))
            items.append(
                {
                    "label": lbl,
                    "fullLabel": r["label"],
                    "remaining": rem,
                    "used": round(used),
                    "resetsAt": resets_ms,
                    "resetText": fmt_countdown(resets_ms, now_ms),
                }
            )
        items.sort(key=lambda x: 0 if x["label"] == "5h" else 1)
        return {
            "id": "claude",
            "name": f"Claude ({plan})" if plan else "Claude",
            "account": email.split("@")[0] if email else "",
            "icon": "icons/claude.svg",
            "items": items,
        }

    return {"id": "claude", "name": "Claude", "icon": "icons/claude.svg", "error": "未登入", "items": []}


def fetch_codex_credits():
    pattern = os.path.join(HOME, ".codex", "sessions", "*", "*", "*", "rollout-*.jsonl*")
    files = sorted(glob.glob(pattern), reverse=True)
    for path in files[:15]:
        try:
            if path.endswith(".zst"):
                zstd_bin = "/opt/homebrew/bin/zstd" if os.path.exists("/opt/homebrew/bin/zstd") else "zstd"
                raw = subprocess.check_output([zstd_bin, "-d", "-c", path], stderr=subprocess.DEVNULL, timeout=2).decode("utf-8", "ignore")
            else:
                with open(path, "r", encoding="utf-8", errors="ignore") as f:
                    raw = f.read()
        except Exception:
            continue
        for line in reversed(raw.splitlines()):
            if '"rate_limits"' not in line:
                continue
            try:
                rl = (json.loads(line).get("payload") or {}).get("rate_limits") or {}
                plan = rl.get("plan_type")
                bal = (rl.get("credits") or {}).get("balance")
                return plan, float(bal) if bal is not None else None
            except Exception:
                continue
    return None, None


def fetch_codex(now_ms, omp_rows):
    plan, bal = fetch_codex_credits()
    extra = f" · ${bal:.0f}" if bal else ""
    title = f"Codex ({plan}{extra})" if plan else f"Codex{extra}"

    for (prov, email), rows in omp_rows.items():
        if prov != "openai-codex":
            continue
        items = []
        seen = set()
        for r in rows:
            lbl = "5h" if "5" in (r["window"] or r["label"] or "") else "7d"
            if lbl in seen:
                continue
            seen.add(lbl)
            resets_ms = r["resets_at"]
            used = r["used_fraction"] * 100.0
            if resets_ms and resets_ms <= now_ms:
                used = 0.0
            rem = max(0, min(100, round(100.0 - used)))
            items.append(
                {
                    "label": lbl,
                    "fullLabel": f"Codex {lbl}",
                    "remaining": rem,
                    "used": round(used),
                    "resetsAt": resets_ms,
                    "resetText": fmt_countdown(resets_ms, now_ms),
                }
            )
        items.sort(key=lambda x: 0 if x["label"] == "5h" else 1)
        if items:
            return {
                "id": "codex",
                "name": title,
                "account": email.split("@")[0] if email else "",
                "icon": "icons/codex.svg",
                "items": items,
            }

    return {"id": "codex", "name": title, "icon": "icons/codex.svg", "error": "無紀錄", "items": []}


# Compact sidebar labels for the groups and windows agy `/usage` reports. Anything
# not listed here is still shown, under the name agy gave it.
AGY_GROUPS = {"Gemini Models": "", "Claude and GPT models": "C/G"}
AGY_WINDOWS = {"Five Hour": "5h", "Weekly": "7d"}


def agy_binary():
    found = shutil.which("agy")
    if found:
        return found
    for path in (os.path.join(HOME, ".local", "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"):
        if os.access(path, os.X_OK):
            return path
    return None


def fetch_agy_usage(now_ms):
    """Live Antigravity quota of the account the `agy` CLI is signed in to.

    `agy -p "/usage"` is the CLI's own read-only answer (no model turn); omp's
    google-antigravity rows go stale unless omp itself uses that provider.
    Returns (email, items) or None. Only the signed-in account is visible, so any
    other account keeps coming from omp's rows.
    """
    exe = agy_binary()
    if not exe:
        return None
    try:
        raw = subprocess.check_output(
            [exe, "-p", "/usage", "--output-format", "json"],
            stderr=subprocess.DEVNULL,
            timeout=25,
            cwd=tempfile.gettempdir(),
        )
        data = json.loads(raw)
        # Anything else means "/usage" was not run as a command, i.e. it went to the
        # model as a prompt: do not parse that.
        if data.get("status") != "SUCCESS" or (data.get("command") or {}).get("name") != "usage":
            return None
        with open(os.path.join(HOME, ".gemini", "antigravity-cli", "cli.log"), "r", encoding="utf-8", errors="ignore") as f:
            who = re.findall(r"authenticated successfully as (\S+@\S+)", f.read())
        if not who:
            return None
        by_key = {}
        order = {}  # group -> first appearance, so the CLI's own order is kept
        for line in (data.get("response") or "").splitlines():
            parts = line.split("\t")
            if len(parts) < 4:
                continue
            group, what, pct, reset = parts[:4]
            if not pct.endswith("%"):
                continue
            win = re.sub(r"\s*Limit Remaining\s*$", "", what).strip()
            # Known names get the compact sidebar labels; an unknown group or window
            # (Google adds or renames them) is shown under its own name, not dropped.
            win_lbl = AGY_WINDOWS.get(win, win)
            grp_lbl = AGY_GROUPS.get(group, group)
            short_lbl = f"{grp_lbl} {win_lbl}".strip()
            order.setdefault(group, len(order))
            rem = max(0, min(100, int(pct[:-1])))
            resets_ms = iso_to_ms(reset) or None  # 1970-01-01 = window not started
            by_key[(group, win)] = {
                "_rank": (order[group], list(AGY_WINDOWS).index(win) if win in AGY_WINDOWS else len(AGY_WINDOWS)),
                "label": short_lbl,
                "fullLabel": f"{group} {win}",
                "remaining": rem,
                "used": 100 - rem,
                "resetsAt": resets_ms,
                "resetText": fmt_countdown(resets_ms, now_ms) if resets_ms else "未使用",
            }
        items = [{k: v for k, v in it.items() if k != "_rank"} for it in sorted(by_key.values(), key=lambda x: x["_rank"])]
        return (who[-1], items) if items else None
    except Exception:
        return None


def fetch_gemini_accounts(now_ms, omp_rows, live=None):
    accounts = []
    # Collect all google-antigravity accounts from omp agent.db
    agy_entries = [(email, rows) for (prov, email), rows in omp_rows.items() if prov == "google-antigravity"]
    # Sort accounts alphabetically for consistent display order
    agy_entries.sort(key=lambda x: x[0])

    order_map = {
        ("Gemini", "5 Hour"): (1, "5h", "Gemini 5h"),
        ("Gemini", "Weekly"): (2, "7d", "Gemini 7d"),
        ("Gemini (Argon)", "Weekly"): (3, "Argon", "Gemini 4 Argon 7d"),
        ("Claude & GPT (shared)", "5 Hour"): (4, "C/G 5h", "Claude/GPT 5h"),
        ("Claude & GPT (shared)", "Weekly"): (5, "C/G 7d", "Claude/GPT 7d"),
    }

    live_email = live[0] if live else None
    # An omp-only account with no usable row (every window reset since its last
    # snapshot) has nothing to show, so it is left out until omp records it again.
    for email, rows in agy_entries:
        if email == live_email:
            continue
        short_acct = email.split("@")[0] if email else "default"
        by_key = {}
        for r in rows:
            key = (r["label"], r["window"])
            if key not in order_map:
                continue
            rank, short_lbl, full_lbl = order_map[key]
            resets_ms = r["resets_at"]
            # omp only records Antigravity usage while it uses that provider. A window
            # that reset after the last snapshot says nothing about the new window:
            # drop it instead of showing "100%, reset" built from a stale row.
            if resets_ms and resets_ms <= now_ms and r["recorded_at"] < resets_ms:
                continue
            used = r["used_fraction"] * 100.0
            rem = max(0, min(100, round(100.0 - used)))
            # Keep the most constrained if duplicate rows exist
            if short_lbl not in by_key or rem < by_key[short_lbl]["remaining"]:
                by_key[short_lbl] = {
                    "_rank": rank,
                    "label": short_lbl,
                    "fullLabel": full_lbl,
                    "remaining": rem,
                    "used": round(used),
                    "resetsAt": resets_ms,
                    "resetText": fmt_countdown(resets_ms, now_ms),
                }
        items = [ {k: v for k, v in it.items() if k != "_rank"} for it in sorted(by_key.values(), key=lambda x: x["_rank"]) ]
        if items:
            accounts.append(
                {
                    "id": f"agy-{short_acct}",
                    "name": f"Gemini ({short_acct})",
                    "account": email,
                    "icon": "icons/antigravity.svg",
                    "items": items,
                }
            )
    if live:
        email, items = live
        short_acct = email.split("@")[0]
        accounts.append(
            {
                "id": f"agy-{short_acct}",
                "name": f"Gemini ({short_acct})",
                "account": email,
                "icon": "icons/antigravity.svg",
                "items": items,
            }
        )
        accounts.sort(key=lambda a: a["account"])
    return accounts


def main():
    force = "--force" in sys.argv
    now_ms = int(time.time() * 1000)

    if not force and os.path.exists(CACHE_PATH):
        try:
            with open(CACHE_PATH, "r", encoding="utf-8") as f:
                cached = json.load(f)
            if now_ms - cached.get("updatedAt", 0) < TTL_SEC * 1000:
                print(json.dumps(cached, ensure_ascii=False))
                return
        except Exception:
            pass

    omp_rows = query_omp_db()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        f_claude = ex.submit(fetch_claude, now_ms, omp_rows)
        f_codex = ex.submit(fetch_codex, now_ms, omp_rows)
        f_agy = ex.submit(fetch_agy_usage, now_ms)
        claude_res = f_claude.result()
        codex_res = f_codex.result()
        agy_live = f_agy.result()

    gemini_list = fetch_gemini_accounts(now_ms, omp_rows, agy_live)
    providers = [claude_res, codex_res, *gemini_list]

    out = {
        "updatedAt": now_ms,
        "updatedText": datetime.datetime.now().strftime("%H:%M:%S"),
        "providers": providers,
    }
    try:
        os.makedirs(os.path.dirname(CACHE_PATH), exist_ok=True)
        with open(CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False)
    except Exception:
        pass

    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
