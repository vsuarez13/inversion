import json, urllib.request
import yfinance as yf
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
KEY = "dc4afshr01qsbokh9gg0dc4afshr01qsbokh9ggg"
for s in ["IDR.MC", "VETO.PA", "GNS.L", "VIE.PA", "RED.MC", "TTE.PA", "NVDA"]:
    t = yf.Ticker(s)
    try: log(s, "SUMMARY", t.recommendations_summary.to_dict("records"))
    except Exception as e: log(s, "SUMMARY ERR", repr(e)[:150])
    try:
        i = t.info; log(s, "INFO", {k: i.get(k) for k in ("recommendationKey", "recommendationMean", "numberOfAnalystOpinions", "targetMeanPrice", "targetHighPrice", "targetLowPrice", "averageAnalystRating")})
    except Exception as e: log(s, "INFO ERR", repr(e)[:150])
    try:
        ud = t.upgrades_downgrades
        log(s, "UPDOWN", len(ud) if ud is not None else None, ud.head(5).reset_index().astype(str).to_dict("records") if ud is not None and len(ud) else "")
    except Exception as e: log(s, "UPDOWN ERR", repr(e)[:150])
    try:
        r = urllib.request.urlopen("https://finnhub.io/api/v1/stock/recommendation?symbol=%s&token=%s" % (s, KEY), timeout=20).read().decode()[:400]
        log(s, "FINNHUB", r)
    except Exception as e: log(s, "FINNHUB ERR", repr(e)[:150])
open("data/_prueba.txt", "w").write("\n".join(out))
