import yfinance as yf
out = []
for q in ["IE00BYX5MD61", "IE00BDZVHT63", "Fidelity MSCI Europe Index Fund P Acc EUR", "Fidelity MSCI Pacific ex-Japan Index Fund P Acc", "Fidelity MSCI Europe Index", "Fidelity MSCI Pacific ex-Japan Index"]:
    try:
        r = yf.Search(q, max_results=15).quotes or []
        out.append(q + " => " + str([(x.get("symbol"), x.get("quoteType"), x.get("exchange"), x.get("longname") or x.get("shortname")) for x in r]))
    except Exception as e:
        out.append(q + " ERR " + repr(e))
for s in ["0P0001CLDH.F", "0P0001CLDG.F", "0P0001CLDF.F", "0P0001CLDE.F", "0P0001CLDJ.F", "0P0001CLDK.F", "0P0001CLDC.F", "0P0001CLDD.F"]:
    try:
        i = yf.Ticker(s).info
        out.append(s + " " + str((i.get("longName"), i.get("quoteType"), i.get("currency"), i.get("navPrice") or i.get("regularMarketPrice"))))
    except Exception as e:
        out.append(s + " ERR")
open("data/_prueba.txt", "w").write("\n".join(out))
