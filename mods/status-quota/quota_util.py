import datetime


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
