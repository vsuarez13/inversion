import re, html
from curl_cffi import requests
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
for s in ["NXT.MC", "IDR.MC"]:
    for base in ["https://finance.yahoo.com", "https://es.finance.yahoo.com"]:
        try:
            r = requests.get(base + "/quote/%s/key-statistics/" % s, impersonate="chrome", timeout=30)
            b = r.text
            log(s, base, r.status_code, len(b))
            filas = re.findall(r"<tr[^>]*>(.*?)</tr>", b, re.S)
            for f in filas[:60]:
                celdas = [html.unescape(re.sub(r"<[^>]+>", " ", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", f, re.S)]
                celdas = [re.sub(r"\s+", " ", c) for c in celdas]
                if celdas: log("   ", celdas[:4])
        except Exception as e:
            log(s, base, "ERR", repr(e)[:200])
open("data/_prueba.txt", "w").write("\n".join(out))
