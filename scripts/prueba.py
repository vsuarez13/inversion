import io, re, urllib.request
import pandas as pd
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
H = {"User-Agent": "Mozilla/5.0"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=60).read()
B = "https://pages.stern.nyu.edu/~adamodar/"
try:
    h = get(B + "New_Home_Page/databreakdown.html").decode("latin-1")
    i = h.lower().find("company")
    log("LINKS", sorted(set(re.findall(r'href="([^"]+\.(?:xls|xlsx|zip))"', h)))[:80])
except Exception as e: log("ERR breakdown", e)
for f in ["vebitdaEurope.xls", "peEurope.xls", "pbvEurope.xls", "psEurope.xls", "marginEurope.xls", "dbtfundEurope.xls", "divfundEurope.xls", "debtdetailsEurope.xls", "vebitda.xls"]:
    try:
        b = get(B + "pc/datasets/" + f)
        x = pd.ExcelFile(io.BytesIO(b))
        log("FILE", f, len(b), x.sheet_names)
        for sh in x.sheet_names[:3]:
            df = x.parse(sh, header=None)
            fila = next((i for i in range(min(len(df), 40)) if any(str(v).strip().lower() == "industry name" for v in df.iloc[i].values)), None)
            log("  sheet", sh, df.shape, "header row", fila)
            if fila is not None:
                log("   cols", [str(v) for v in df.iloc[fila].values])
                if fila > 0: log("   prev", [str(v) for v in df.iloc[fila-1].values])
                log("   row1", [str(v) for v in df.iloc[fila+1].values][:14])
                log("   date-ish", [str(v) for v in df.iloc[:fila, :3].values.ravel() if str(v) != "nan"][:8])
    except Exception as e:
        log("ERR", f, repr(e)[:200])
open("data/_prueba.txt", "w").write("\n".join(out))
