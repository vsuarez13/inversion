import json, gzip
import financedatabase as fd
out = []
def log(*a): out.append(" ".join(str(x) for x in a))
for nombre, cls in [("equities", fd.Equities), ("etfs", fd.ETFs), ("funds", fd.Funds)]:
    try:
        df = cls().select()
        log(nombre, len(df), list(df.columns))
        con = df[df["isin"].notna()] if "isin" in df.columns else df.iloc[0:0]
        log("  con ISIN", len(con), "ISIN únicos", con["isin"].nunique() if len(con) else 0)
        for q in ["nvidia", "nueva expres", "indra", "vetoquinol", "amundi ibex", "ishares us index"]:
            m = df[df["name"].fillna("").str.lower().str.contains(q)]
            log("   ", q, len(m), m.reset_index()[[c for c in ["symbol", "name", "isin", "country", "exchange", "market_cap"] if c in m.reset_index().columns]].head(4).astype(str).values.tolist())
    except Exception as e:
        log(nombre, "ERR", repr(e)[:300])
open("data/_prueba.txt", "w").write("\n".join(out))
