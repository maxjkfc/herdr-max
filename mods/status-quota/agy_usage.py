"""Parsing of `agy -p "/usage"` (the Antigravity CLI's own read-only quota answer).

One tab-separated record per line: group, window, "NN%", reset time (ISO, UTC).
Pure: no I/O, so the format handling can be tested without agy.
"""
import re

from quota_util import fmt_countdown, iso_to_ms

# Compact sidebar labels for the groups and windows agy reports. Anything not listed
# here is still shown, under the name agy gave it.
AGY_GROUPS = {"Gemini Models": "", "Claude and GPT models": "C/G"}
AGY_WINDOWS = {"Five Hour": "5h", "Weekly": "7d"}


def parse_usage(response, now_ms):
    """Quota items for the sidebar, in agy's own group order (5h before 7d).

    A line that does not parse is skipped on its own; the rest still show.
    """
    by_key = {}
    order = {}
    windows = list(AGY_WINDOWS)
    for line in (response or "").splitlines():
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 4:
            continue
        group, what, pct, reset = parts[:4]
        if pct.lower() == "disabled":
            # A bucket the account has switched off: no percentage, shown greyed.
            rem = None
        elif pct.endswith("%"):
            try:
                rem = max(0, min(100, round(float(pct[:-1]))))
            except ValueError:
                continue
        else:
            continue
        win = re.sub(r"\s*Limit Remaining\s*$", "", what).strip()
        resets_ms = iso_to_ms(reset)
        if resets_ms is None:
            reset_text = "—"
        elif resets_ms == 0:  # 1970-01-01: the window has not started
            resets_ms, reset_text = None, "未使用"
        else:
            reset_text = fmt_countdown(resets_ms, now_ms)
        order.setdefault(group, len(order))
        by_key[(group, win)] = (
            (order[group], windows.index(win) if win in AGY_WINDOWS else len(windows)),
            {
                "label": f"{AGY_GROUPS.get(group, group)} {AGY_WINDOWS.get(win, win)}".strip(),
                "fullLabel": f"{group} {win}",
                "remaining": rem,
                "used": None if rem is None else 100 - rem,
                "resetsAt": resets_ms,
                "resetText": "停用" if rem is None else reset_text,
                **({"disabled": True} if rem is None else {}),
            },
        )
    return [item for _, item in sorted(by_key.values(), key=lambda x: x[0])]
