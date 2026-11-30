import json, time, urllib.request
from datetime import date, timedelta
import yfinance as yf
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
log("yfinance", yf.__version__)
try:
    cal = yf.Calendars()
    df = cal.get_earnings_calendar(start=date.today().isoformat(), end=(date.today() + timedelta(days=60)).isoformat(), limit=100)
    log("CAL earnings", None if df is None else (df.shape, list(df.columns)))
    if df is not None: log(df.head(8).reset_index().astype(str).to_dict("records"))
    try:
        df2 = cal.get_earnings_calendar(market_cap=50_000_000_000, start=date.today().isoformat(), end=(date.today() + timedelta(days=60)).isoformat(), limit=100)
        log("CAL >50B", None if df2 is None else df2.shape, df2.head(10).reset_index().astype(str).to_dict("records") if df2 is not None else "")
    except Exception as e: log("CAL mc ERR", repr(e)[:200])
except Exception as e: log("CAL ERR", repr(e)[:300])
t0 = time.time()
n = 0
for s in ["AAPL", "SAP.DE", "7203.T", "0700.HK", "ASML.AS", "NESN.SW", "SAN.MC", "MC.PA", "HSBA.L", "RELIANCE.NS"]:
    try:
        nn = yf.Ticker(s).news or []
        n += len(nn)
        log("NEWS", s, len(nn), [((x.get("content") or {}).get("provider") or {}).get("displayName") for x in nn[:10]])
    except Exception as e: log("NEWS ERR", s, repr(e)[:150])
log("tiempo news 10", round(time.time() - t0, 1))
t0 = time.time()
try:
    d = yf.download(["AAPL", "SAP.DE", "7203.T", "0700.HK", "ASML.AS", "NESN.SW", "SAN.MC", "MC.PA", "HSBA.L", "RELIANCE.NS"] * 1, period="5d", interval="1d", progress=False, threads=True)
    log("DL", d.shape, round(time.time() - t0, 1))
except Exception as e: log("DL ERR", repr(e)[:200])
KEY = "dc4afshr01qsbokh9gg0dc4afshr01qsbokh9ggg"
for u in ["https://finnhub.io/api/v1/news?category=general&token=" + KEY, "https://finnhub.io/api/v1/calendar/earnings?from=%s&to=%s&token=%s" % (date.today(), date.today() + timedelta(days=30), KEY)]:
    try:
        j = json.loads(urllib.request.urlopen(u, timeout=30).read().decode())
        if isinstance(j, list): log("FH news", len(j), [(x["source"], x["headline"][:70]) for x in j[:8]])
        else:
            ec = j.get("earningsCalendar", [])
            log("FH cal", len(ec), ec[:3], sorted(set(x["symbol"].split(".")[-1] if "." in x["symbol"] else "US" for x in ec))[:30])
    except Exception as e: log("FH ERR", u[:60], repr(e)[:150])
open("data/_prueba.txt", "w").write("\n".join(out))
