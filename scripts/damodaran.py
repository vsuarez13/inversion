"""Descarga los datos sectoriales de Aswath Damodaran (NYU Stern) por región y su lista de empresas por industria.
Genera:
  data/damodaran.json        -> múltiplos y márgenes de cada industria en cada región
  data/damodaran_mapa.json   -> ISIN -> (industria, región) para las empresas que se pueden identificar
  data/damodaran_pares.json  -> candidatos a competidores (las mayores de cada industria y región)
Damodaran actualiza los datos cada enero; se comprueba cada mes."""
import io, json, os, re, sys, urllib.request
from datetime import datetime, timezone
import pandas as pd

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
BASE = "https://pages.stern.nyu.edu/~adamodar/pc/datasets/"
PAGINA = "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datacurrent.html"
REGIONES = {"us": "", "europa": "Europe", "japon": "Japan", "resto": "Rest", "emergentes": "emerg", "china": "China", "india": "India", "global": "Global"}
H = {"User-Agent": "Mozilla/5.0 (uso personal)"}


def bajar(nombre):
    return urllib.request.urlopen(urllib.request.Request(BASE + nombre, headers=H), timeout=120).read()


def tabla(nombre):
    x = pd.ExcelFile(io.BytesIO(bajar(nombre)))
    hoja = next(s for s in x.sheet_names if "indus" in s.lower())
    df = x.parse(hoja, header=None)
    fila = next(i for i in range(40) if str(df.iloc[i, 0]).strip().lower() == "industry name")
    fecha = None
    for r in df.iloc[:fila].values:   # «Date updated:» está en la cabecera de la propia hoja
        for j, v in enumerate(r[:-1]):
            if str(v).strip().lower().startswith("date updated"):
                try:
                    fecha = str(pd.Timestamp(r[j + 1]).date())
                except Exception:
                    pass
    cols = [str(c).strip() for c in df.iloc[fila].values]
    datos = {}
    for r in df.iloc[fila + 1:].values:
        ind = str(r[0]).strip()
        if not ind or ind == "nan" or ind.lower().startswith("total market"):
            if ind.lower().startswith("total market"):
                datos["_mercado"] = list(r)
            continue
        datos[ind] = list(r)
    return cols, datos, fecha


def num(v, factor=1.0):
    try:
        f = float(v)
        return None if f != f else round(f * factor, 4)
    except (TypeError, ValueError):
        return None


def col(cols, nombre, n=0):
    idx = [i for i, c in enumerate(cols) if c.lower() == nombre.lower()]
    return idx[n] if len(idx) > n else None


NOMBRES_US = {"pe": "pedata", "pbv": "pbvdata", "ps": "psdata"}


def archivo(base, suf):
    return (NOMBRES_US.get(base, base) if suf == "" else base + suf) + ".xls"


def region(suf):
    out, fechas = {}, set()
    def tabla_r(base):
        try:
            return tabla(archivo(base, suf))
        except Exception as ex:
            print("  sin", archivo(base, suf), repr(ex)[:120], file=sys.stderr)
            return [], {}, None
    def poner(ind, k, v):
        if v is not None:
            out.setdefault(ind, {})[k] = v
    # EV/EBITDA, EV/EBIT (solo empresas con EBITDA positivo, como las tablas web de Damodaran)
    c, d, f = tabla_r("vebitda"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "n", num(r[1])); poner(ind, "ev_ebitda", num(r[col(c, "EV/EBITDA")])); poner(ind, "ev_ebit", num(r[col(c, "EV/EBIT")]))
    c, d, f = tabla_r("pe"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "per_actual", num(r[col(c, "Current PE")])); poner(ind, "per_ttm_media", num(r[col(c, "Trailing PE")]))
        poner(ind, "per_fwd", num(r[col(c, "Forward PE")]))
        i = next((i for i, x in enumerate(c) if "only money making" in x.lower()), None)
        poner(ind, "per_ttm", num(r[i]) if i is not None else None)
        i = next((i for i, x in enumerate(c) if "expected growth" in x.lower()), None)
        poner(ind, "crec_bpa_5a", num(r[i], 100) if i is not None else None)
        poner(ind, "peg", num(r[col(c, "PEG Ratio")])); poner(ind, "pct_perdidas", num(r[2], 100))
    c, d, f = tabla_r("pbv"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "p_vc", num(r[col(c, "PBV")])); poner(ind, "roe", num(r[col(c, "ROE")], 100)); poner(ind, "roic", num(r[col(c, "ROIC")], 100))
    c, d, f = tabla_r("ps"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "p_ventas", num(r[col(c, "Price/Sales")])); poner(ind, "ev_ventas", num(r[col(c, "EV/Sales")]))
    c, d, f = tabla_r("margin"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "margen_bruto", num(r[col(c, "Gross Margin")], 100)); poner(ind, "margen_neto", num(r[col(c, "Net Margin")], 100))
        poner(ind, "margen_operativo", num(r[col(c, "Pre-tax Unadjusted Operating Margin")], 100)); poner(ind, "margen_ebitda", num(r[col(c, "EBITDA/Sales")], 100))
    c, d, f = tabla_r("dbtfund"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "deuda_ebitda", num(r[col(c, "Debt to EBITDA")]))
        dc = num(r[col(c, "Book Debt to Capital")])
        poner(ind, "deuda_patrimonio", round(dc / (1 - dc), 4) if dc is not None and dc < 1 else None)
    c, d, f = tabla_r("divfund"); fechas.add(f)
    for ind, r in d.items():
        poner(ind, "rent_dividendo", num(r[col(c, "Dividend Yield")], 100)); poner(ind, "payout", num(r[col(c, "Dividend Payout")], 100))
    return out, sorted(x for x in fechas if x)


# Damodaran «Exchange:Ticker» -> sufijo de Yahoo
EXCH = {"BME": ".MC", "ENXTPA": ".PA", "ENXTAM": ".AS", "ENXTBR": ".BR", "ENXTLS": ".LS", "LSE": ".L", "AIM": ".L", "XTRA": ".DE", "DB": ".F",
        "BIT": ".MI", "SWX": ".SW", "SEHK": ".HK", "TSE": ".T", "TSX": ".TO", "TSXV": ".V", "OM": ".ST", "CPSE": ".CO", "HLSE": ".HE", "OB": ".OL",
        "WBAG": ".VI", "ASX": ".AX", "ISE": ".IR", "KOSE": ".KS", "KOSDAQ": ".KQ", "TWSE": ".TW", "TPEX": ".TWO", "SHSE": ".SS", "SZSE": ".SZ",
        "NSEI": ".NS", "BSE": ".BO", "BOVESPA": ".SA", "BMV": ".MX", "JSE": ".JO", "SASE": ".SR", "TASE": ".TA", "SGX": ".SI", "IDX": ".JK",
        "SET": ".BK", "BVB": ".RO", "WSE": ".WA", "ATSE": ".AT", "IBSE": ".IS", "NZSE": ".NZ", "BVL": ".LM", "SNSE": ".SN", "BOVESPA ": ".SA"}
US = {"NasdaqGS", "NasdaqGM", "NasdaqCM", "NYSE", "NYSEAM", "BATS", "ARCA", "NYSEArca", "OTCPK"}


def yahoo(et):
    if ":" not in str(et):
        return None
    ex, tk = str(et).split(":", 1)
    if ex in US:
        return tk.replace(".", "-")
    suf = EXCH.get(ex)
    if not suf:
        return None
    if suf == ".HK":
        tk = tk.zfill(4)
    if suf in (".KS", ".KQ") and tk.startswith("A"):
        tk = tk[1:]
    return tk + suf


def region_de(grupo, subgrupo):
    g, s = str(grupo), str(subgrupo)
    if g == "United States": return "us"
    if g == "Developed Europe": return "europa"
    if g == "Japan": return "japon"
    if g.startswith("Australia"): return "resto"
    if s == "China": return "china"
    if s == "India": return "india"
    return "emergentes"


def main():
    sal = {"fuente": {"nombre": "Aswath Damodaran (NYU Stern) · datos por industria y región", "url": PAGINA, "datasets": BASE},
           "generado": datetime.now(timezone.utc).isoformat(timespec="minutes"), "regiones": {}, "fechas": []}
    for k, suf in REGIONES.items():
        try:
            datos, fechas = region(suf)
            sal["regiones"][k] = datos
            sal["fechas"] += fechas
            print("región", k, len(datos), "industrias", fechas)
        except Exception as ex:
            print("ERROR región", k, repr(ex), file=sys.stderr)
    sal["fechas"] = sorted(set(sal["fechas"]))
    sal["fecha_datos"] = sal["fechas"][-1] if sal["fechas"] else None
    if len(sal["regiones"]) < 3:
        sys.exit("Faltan regiones: no se sobrescribe")
    with open(os.path.join(DATOS, "damodaran.json"), "w", encoding="utf-8") as f:
        json.dump(sal, f, ensure_ascii=False, separators=(",", ":"))
    # Lista de empresas por industria -> ISIN (cruzando con el índice del buscador por símbolo de Yahoo)
    x = pd.ExcelFile(io.BytesIO(bajar("indname.xlsx")))
    df = x.parse("By industry")
    busc = json.load(open(os.path.join(DATOS, "buscador.json"), encoding="utf-8"))["filas"]
    por_sym = {}
    for nom, isin, sym, tipo, tam in busc:
        if tipo == "A" and sym:
            por_sym.setdefault(sym.upper(), (isin, nom, tam))
    base = {}
    for archivo in ("empresas.json", "empresas_auto.json"):
        try:
            for isin, e in json.load(open(os.path.join(DATOS, archivo), encoding="utf-8"))["empresas"].items():
                if e.get("yahoo"):
                    base[e["yahoo"].upper()] = isin
        except Exception:
            pass
    inds = sorted(df["Industry Group"].dropna().astype(str).unique())
    regs = list(REGIONES.keys())
    mapa, pares, cubiertas = {}, {}, 0
    for r in df.itertuples(index=False):
        sym = yahoo(r[1])
        ind = str(r[2])
        if not sym or ind == "nan":
            continue
        reg = region_de(r[6], r[7])
        hit = por_sym.get(sym.upper())
        isin = base.get(sym.upper()) or (hit[0] if hit else None)
        if not isin:
            continue
        cubiertas += 1
        mapa[isin] = [inds.index(ind), regs.index(reg)]
        nombre = re.sub(r"\s*\([^)]*:[^)]*\)\s*$", "", str(r[0]))
        pares.setdefault(ind + "|" + reg, []).append([nombre, isin, sym, hit[2] if hit else 0])
    # Fichas de la base que no se han cruzado por símbolo (ADR con otro ticker, cambios de ticker…): se buscan por el nombre de la empresa
    def norma(t):
        t = re.sub(r"\s*\([^)]*\)\s*$", "", str(t)).lower().replace("'", "").replace("’", "")
        t = re.sub(r"[^a-z0-9 ]", " ", t)
        t = re.sub(r"\b(inc|corp|corporation|co|company|sa|s a|plc|se|nv|ag|ltd|limited|group|holdings?|the|and)\b", " ", t)
        return re.sub(r"\s+", "", t)
    por_nombre = {}
    for r in df.itertuples(index=False):
        if str(r[2]) != "nan":
            por_nombre.setdefault(norma(r[0]), (str(r[2]), region_de(r[6], r[7])))
    for archivo in ("empresas.json", "empresas_auto.json"):
        try:
            emp = json.load(open(os.path.join(DATOS, archivo), encoding="utf-8"))["empresas"]
        except Exception:
            continue
        for isin, e in emp.items():
            if isin in mapa or e.get("tipo"):
                continue
            hit = por_nombre.get(norma(e.get("nombre", "")))
            if hit:
                mapa[isin] = [inds.index(hit[0]), regs.index(hit[1])]
                print("  por nombre:", isin, e.get("nombre"), "->", hit)
            else:
                print("  SIN INDUSTRIA:", isin, e.get("nombre"))
    for k in pares:
        pares[k] = sorted(pares[k], key=lambda p: -p[3])[:15]
    with open(os.path.join(DATOS, "damodaran_mapa.json"), "w", encoding="utf-8") as f:
        json.dump({"industrias": inds, "regiones": regs, "isin": mapa}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(DATOS, "damodaran_pares.json"), "w", encoding="utf-8") as f:
        json.dump(pares, f, ensure_ascii=False, separators=(",", ":"))
    print("empresas Damodaran:", len(df), "identificadas con ISIN:", cubiertas)
    for isin in ["ES0118594417", "FR0004186856", "GB0002074580", "FR0000124141", "ES0173093024", "FR0000120271", "US67066G1040", "US80004C2008", "ES0126962069"]:
        m = mapa.get(isin)
        print(" ", isin, (inds[m[0]], regs[m[1]]) if m else "SIN MAPA")
    print("INDUSTRIAS", json.dumps(inds, ensure_ascii=False))


if __name__ == "__main__":
    main()
