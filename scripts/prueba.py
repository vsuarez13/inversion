import json, time
import yfinance as yf
from yfinance.data import YfData
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
T = ["trailingMarketCap", "trailingEnterpriseValue", "trailingPeRatio", "trailingForwardPeRatio", "trailingPegRatio", "trailingPsRatio", "trailingPbRatio",
     "trailingEnterprisesValueRevenueRatio", "trailingEnterprisesValueEBITDARatio"]
for s in ["NXT.MC", "IDR.MC", "NVDA", "GNS.L"]:
    t = yf.Ticker(s); i = t.info
    log(s, "INFO", {k: i.get(k) for k in ("trailingPE", "forwardPE", "trailingEps", "priceToBook", "priceToSalesTrailing12Months", "enterpriseToEbitda", "enterpriseToRevenue", "marketCap", "enterpriseValue", "currentPrice", "trailingPegRatio")})
    try:
        d = YfData(session=None)
        now = int(time.time())
        url = "https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/%s?symbol=%s&type=%s&period1=%d&period2=%d" % (s, s, ",".join(T), now - 86400 * 10, now + 86400)
        r = d.cache_get(url=url) if hasattr(d, "cache_get") else d.get(url=url)
        j = r.json()
        for res in j["timeseries"]["result"]:
            typ = res["meta"]["type"][0]
            vals = res.get(typ) or []
            log("  ", typ, [(v.get("asOfDate"), (v.get("reportedValue") or {}).get("raw")) for v in vals if v][-3:])
    except Exception as e:
        log(s, "TS ERR", repr(e)[:300])
open("data/_prueba.txt", "w").write("\n".join(out))
