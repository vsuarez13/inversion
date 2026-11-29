"""Genera data/buscador.json: nombres de empresas cotizadas y ETF del mundo con su ISIN, para buscar por nombre.
Fuente: FinanceDatabase (https://github.com/JerBouma/FinanceDatabase, licencia MIT). Se regenera cada semana."""
import json, os, re, unicodedata
from datetime import datetime, timezone
import financedatabase as fd

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
SUFIJO = {"ES": "MC", "FR": "PA", "NL": "AS", "BE": "BR", "PT": "LS", "GB": "L", "DE": "DE", "IT": "MI", "CH": "SW", "HK": "HK", "JP": "T",
          "CA": "TO", "SE": "ST", "DK": "CO", "FI": "HE", "NO": "OL", "AT": "VI", "AU": "AX", "IE": "L", "LU": "L"}
TAM = {"Mega Cap": 6, "Large Cap": 5, "Mid Cap": 4, "Small Cap": 3, "Micro Cap": 2, "Nano Cap": 1}
ISIN = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")


def prioridad(isin, sym):
    """Prefiere la cotización en la bolsa del país del ISIN (la principal); si no, la que tenga menos sufijos raros."""
    pais = isin[:2]
    if pais == "US":
        return 0 if "." not in sym else 2
    suf = SUFIJO.get(pais)
    return 0 if suf and sym.endswith("." + suf) else 1 if sym.endswith(".L") or sym.endswith(".DE") else 2


def limpio(nombre):
    return re.sub(r"\s+", " ", str(nombre or "")).strip()


def main():
    filas = {}
    for tipo, cls in (("A", fd.Equities), ("E", fd.ETFs)):
        df = cls().select().reset_index()
        if "delisted" in df.columns:
            df = df[df["delisted"] != True]  # noqa: E712
        for r in df.itertuples(index=False):
            isin, sym, nom = getattr(r, "isin", None), getattr(r, "symbol", ""), limpio(getattr(r, "name", ""))
            if not isinstance(isin, str) or not ISIN.match(isin) or not nom:
                continue
            tam = TAM.get(getattr(r, "market_cap", None), 0) if tipo == "A" else 2
            p = prioridad(isin, sym)
            prev = filas.get(isin)
            if prev is None or p < prev["p"]:
                filas[isin] = {"n": nom, "s": sym, "t": tipo, "c": tam, "p": p}
    # Las fichas de tu base siempre aparecen (incluidos fondos que no están en FinanceDatabase)
    for archivo in ("empresas.json", "empresas_auto.json"):
        try:
            for isin, e in json.load(open(os.path.join(DATOS, archivo), encoding="utf-8"))["empresas"].items():
                t = "F" if e.get("tipo") == "fondo" else "E" if e.get("tipo") == "etf" else "A"
                filas[isin] = {"n": e["nombre"], "s": e.get("yahoo") or e.get("ticker") or "", "t": t, "c": max(3, (filas.get(isin) or {}).get("c", 0)), "p": 0}
        except Exception as ex:
            print("base", archivo, ex)
    lista = sorted(([v["n"], k, v["s"], v["t"], v["c"]] for k, v in filas.items()), key=lambda x: (-x[4], x[0].lower()))
    out = {"actualizado": datetime.now(timezone.utc).isoformat(timespec="minutes"),
           "fuente": {"nombre": "FinanceDatabase (JerBouma)", "url": "https://github.com/JerBouma/FinanceDatabase"},
           "campos": ["nombre", "isin", "simbolo", "tipo", "tamaño"], "filas": lista}
    with open(os.path.join(DATOS, "buscador.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("buscador:", len(lista), "valores;", sum(1 for x in lista if x[3] == "A"), "acciones,", sum(1 for x in lista if x[3] == "E"), "ETF")
    for q in ("FR0010655746", "IE000N4ZYX28"):
        print(q, filas.get(q))


if __name__ == "__main__":
    main()
