import json, urllib.request
import yfinance as yf
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
KEY = "dc4afshr01qsbokh9gg0dc4afshr01qsbokh9ggg"
for s in ["IDR.MC", "VETO.PA", "GNS.L", "VIE.PA", "RED.MC", "TTE.PA", "NVDA"]:
    t = yf.Ticker(s)
    try: log(s, "CAL", {k: str(v) for k, v in (t.calendar or {}).items()})
    except Exception as e: log(s, "CAL ERR", repr(e)[:150])
    try:
        ed = t.get_earnings_dates(limit=8)
        log(s, "EDATES", ed.reset_index().astype(str).to_dict("records") if ed is not None else None)
    except Exception as e: log(s, "EDATES ERR", repr(e)[:150])
    try:
        n = t.news or []
        log(s, "NEWS", len(n), [ (x.get("content") or x).get("title") for x in n[:4]], json.dumps(n[0], ensure_ascii=False)[:700] if n else "")
    except Exception as e: log(s, "NEWS ERR", repr(e)[:150])
for u in ["https://finnhub.io/api/v1/calendar/earnings?from=2026-11-01&to=2027-03-31&symbol=NVDA&token=" + KEY,
          "https://finnhub.io/api/v1/calendar/earnings?from=2026-11-01&to=2027-03-31&symbol=IDR.MC&token=" + KEY,
          "https://finnhub.io/api/v1/company-news?symbol=NVDA&from=2026-11-20&to=2026-11-29&token=" + KEY]:
    try: log("FH", u.split("?")[0][-30:], urllib.request.urlopen(u, timeout=20).read().decode()[:600])
    except Exception as e: log("FH ERR", u[:80], repr(e)[:120])
open("data/_prueba.txt", "w").write("\n".join(out))
