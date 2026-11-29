import io, urllib.request
import pandas as pd
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
H = {"User-Agent": "Mozilla/5.0"}
for u in ["https://pages.stern.nyu.edu/~adamodar/pc/datasets/indname.xlsx", "https://pages.stern.nyu.edu/~adamodar/pc/datasets/indname.xls"]:
    try:
        b = urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=120).read()
        x = pd.ExcelFile(io.BytesIO(b))
        log("FILE", u, len(b), x.sheet_names)
        for sh in x.sheet_names:
            df = x.parse(sh, header=None, nrows=12)
            log(" sheet", sh); [log("   ", [str(v) for v in r][:12]) for r in df.values[:10]]
        sh = x.sheet_names[-1]
        df = x.parse(sh, header=None)
        log(" filas última hoja", len(df))
        for q in ["Indra", "Vetoquinol", "Genus", "Veolia", "Redeia", "TotalEnergies", "NVIDIA", "Sandisk", "Nueva Expres"]:
            m = df[df.apply(lambda r: r.astype(str).str.contains(q, case=False).any(), axis=1)]
            log("  ", q, [list(map(str, r))[:10] for r in m.values[:2]])
        break
    except Exception as e:
        log("ERR", u, repr(e)[:200])
open("data/_prueba.txt", "w").write("\n".join(out))
