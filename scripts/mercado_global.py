"""Lo más importante del día en los mercados y el calendario de resultados de las mayores empresas del mundo.
Universo: las acciones «Mega» y «Large cap» del índice del buscador (unas 2.000) más las de tu base.
Genera data/mercado.json (noticias destacadas, grandes movimientos, noticias generales) y data/calendario_global.json."""
import json, os, re, sys, time, unicodedata, urllib.request
from datetime import datetime, timezone, timedelta
import yfinance as yf

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
FH_KEY = "dc4afshr01qsbokh9gg0dc4afshr01qsbokh9ggg"

FIABLES = {"reuters": 3, "bloomberg": 3, "the wall street journal": 3, "wsj": 3, "financial times": 3, "ft": 3, "barron": 2, "barrons.com": 2,
           "cnbc": 2, "associated press": 2, "ap": 2, "afp": 2, "dow jones": 2, "marketwatch": 2, "investing.com": 2, "mt newswires": 1,
           "business wire": 2, "globenewswire": 2, "pr newswire": 2, "nikkei": 2, "the telegraph": 1, "fortune": 1, "axios": 1, "euronews": 1,
           "europa press": 2, "efe": 2, "yahoo finance": 1, "investor's business daily": 1}
EVENTOS = [  # (tipo, peso, expresión) · se comprueban en este orden
    ("rating", 2, r"\b(upgrades?|downgrades?|upgraded|downgraded|initiates?|reiterates?|price target|rates .* (outlook|aaa|aa|bbb|bb)|fitch|moody'?s|s&p global ratings|overweight|underweight|outperform)\b"),
    ("aviso", 6, r"profit warning|cuts? (its )?(guidance|forecast|outlook)|lowers? (its )?(guidance|forecast|outlook)|slashes? (forecast|outlook)|warns? (on|of) (profit|earnings|sales)"),
    ("operacion", 6, r"\b(to (buy|acquire)|acquires?|acquisition of|merger|merge with|takeover|bid for|buyout|agrees to sell|spin[- ]?off|tender offer)\b"),
    ("directivo", 4, r"\b(ceo|chief executive|chairman|chairwoman|cfo)\b.*\b(steps? down|resigns?|ousted|replaced|to leave|appoint|names|successor)\b|\b(appoints?|names)\b.*\b(ceo|chief executive)\b"),
    ("legal", 4, r"\b(bankruptcy|chapter 11|default|insolvency|fraud|probe|investigation|antitrust|fined?|lawsuit|recall|sanction)\b"),
    ("previsiones", 4, r"\b(raises?|boosts?|lifts?|hikes?) (its )?(guidance|forecast|outlook)|(beats?|tops?|misses?) (estimates|expectations|forecasts)|record (profit|revenue|sales)"),
    ("dividendo", 3, r"\b(dividend|buyback|share repurchase)\b"),
    ("resultados", 3, r"\b(earnings|quarterly (results|profit|revenue)|q[1-4] (results|profit|earnings|sales)|first-quarter|second-quarter|third-quarter|fourth-quarter|full-year results|annual results|half-year)\b"),
]
ESTA_SEMANA = 72 * 3600   # últimos 3 días (cubre fines de semana)


def leer(n, defecto):
    try:
        return json.load(open(os.path.join(DATOS, n), encoding="utf-8"))
    except Exception:
        return defecto


def norm(t):
    t = unicodedata.normalize("NFD", str(t)).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"[^a-z0-9 ]+", " ", t)
    return re.sub(r"\b(s ?a|sa|inc|plc|ag|se|nv|spa|corp|corporation|ltd|limited|co|company|holdings?|group|the)\b", " ", t).split()


def universo():
    filas = leer("buscador.json", {"filas": []})["filas"]
    base = {}
    for a in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(a, {"empresas": {}})["empresas"].items():
            if not e.get("tipo") and e.get("yahoo"):
                base[isin] = e
    vistos, out = set(), []
    for isin, e in base.items():
        out.append({"nombre": e["nombre"], "isin": isin, "s": e["yahoo"], "tam": 6, "base": True})
        vistos.add(" ".join(norm(e["nombre"])))
    for nom, isin, sym, tipo, tam in filas:
        if tipo != "A" or tam < 5 or not sym or isin in base:
            continue
        if re.search(r"\b(cdr|adr|gdr|bdr|depositary)\b", nom, re.I):
            continue
        k = " ".join(norm(nom))
        if k in vistos:
            continue
        vistos.add(k)
        out.append({"nombre": nom, "isin": isin, "s": sym, "tam": tam, "base": False})
    return out


def movimientos(uni):
    """Variación del último día de cada empresa (descarga en bloque)."""
    cambios = {}
    syms = [u["s"] for u in uni]
    for i in range(0, len(syms), 250):
        trozo = syms[i:i + 250]
        try:
            d = yf.download(trozo, period="5d", interval="1d", progress=False, threads=True, auto_adjust=False)["Close"]
            for s in trozo:
                try:
                    c = d[s].dropna()
                    if len(c) >= 2 and c.iloc[-2]:
                        cambios[s] = (round((c.iloc[-1] / c.iloc[-2] - 1) * 100, 2), c.index[-1].date().isoformat())
                except Exception:
                    pass
        except Exception as ex:
            print("descarga ERROR", ex, file=sys.stderr)
    return cambios


def evento(titulo, resumen=""):
    """Clasifica por el titular; si el titular no dice nada, mira el resumen (con menos peso)."""
    for tipo, peso, rx in EVENTOS:
        if re.search(rx, titulo, re.I):
            return tipo, peso
    for tipo, peso, rx in EVENTOS:
        if tipo != "rating" and re.search(rx, resumen, re.I):
            return tipo, round(peso * 0.6, 1)
    return None, 0


def noticias(uni, cambios):
    ahora = datetime.now(timezone.utc)
    cand = []
    for u in uni:
        try:
            nn = yf.Ticker(u["s"]).news or []
        except Exception:
            nn = []
        palabras = [p for p in norm(u["nombre"]) if len(p) > 2][:2]
        for n in nn:
            c = n.get("content") or n
            medio = ((c.get("provider") or {}).get("displayName") or "").strip()
            peso_m = FIABLES.get(medio.lower())
            if not peso_m:
                continue
            tit, res = c.get("title") or "", c.get("summary") or ""
            url = ((c.get("canonicalUrl") or {}).get("url") or (c.get("clickThroughUrl") or {}).get("url") or "")
            try:
                fecha = datetime.fromisoformat((c.get("pubDate") or "").replace("Z", "+00:00"))
            except Exception:
                continue
            if not url.startswith("https://") or (ahora - fecha).total_seconds() > ESTA_SEMANA:
                continue
            tn = " ".join(norm(tit))
            if not palabras or not all(p in tn.split() for p in palabras[:1]):
                continue  # la noticia tiene que hablar de la empresa en el titular
            tipo, peso_e = evento(tit, res)
            mov = cambios.get(u["s"], (None, None))[0]
            if not tipo and (mov is None or abs(mov) < 5) and not (peso_m >= 3 and (u["tam"] == 6 or u["base"])):
                continue   # sin hecho importante solo entran las gigantes (o tu base) en medios de máxima confianza
            punt = peso_e + peso_m + (3 if u["tam"] == 6 else 1.5) + (4 if u["base"] else 0)
            if mov is not None:
                punt += 4 if abs(mov) >= 10 else 2 if abs(mov) >= 5 else 0
            punt -= (ahora - fecha).total_seconds() / 3600 / 24   # pierde un punto por día
            cand.append({"empresa": u["nombre"], "isin": u["isin"], "simbolo": u["s"], "base": u["base"], "tam": u["tam"], "titulo": tit, "resumen": res[:350],
                         "medio": medio, "url": url, "fecha": fecha.isoformat(timespec="minutes"), "tipo": tipo or ("movimiento" if mov is not None and abs(mov) >= 5 else "noticia"), "cambio": mov, "puntos": round(punt, 2)})
        time.sleep(0.05)
    cand.sort(key=lambda x: -x["puntos"])
    out, vistas = [], {}
    for x in cand:   # sin repetir la misma historia: una por empresa y tipo, y titulares casi iguales fuera
        k = x["isin"]   # una noticia por empresa: la más importante
        if k in vistas:
            continue
        if any(len(set(x["titulo"].lower().split()) & set(o["titulo"].lower().split())) > 0.7 * len(set(x["titulo"].lower().split())) for o in out):
            continue
        vistas[k] = 1
        out.append(x)
        if len(out) == 30:
            break
    return out


def generales():
    try:
        j = json.loads(urllib.request.urlopen("https://finnhub.io/api/v1/news?category=general&token=" + FH_KEY, timeout=30).read().decode())
    except Exception as ex:
        print("finnhub ERROR", ex, file=sys.stderr)
        return []
    temas = re.compile(r"stock|market|shares|fed\b|ecb|central bank|rates?\b|inflation|bond|yield|oil|dollar|euro|earnings|recession|gdp|tariff|wall street|nasdaq|s&p|dow", re.I)
    out = []
    for x in j:
        if x.get("source") in ("Reuters", "CNBC", "Bloomberg", "MarketWatch") and temas.search(x.get("headline", "") + " " + x.get("summary", "")) and str(x.get("url", "")).startswith("https://"):
            out.append({"titulo": re.sub(r"\s+-\s+Reuters$", "", x["headline"]), "resumen": (x.get("summary") or "")[:300], "medio": x["source"], "url": x["url"],
                        "fecha": datetime.fromtimestamp(x["datetime"], timezone.utc).isoformat(timespec="minutes")})
        if len(out) == 10:
            break
    return out


def fechas_finnhub(hoy):
    """Calendario de resultados de Finnhub (EE. UU. sobre todo), por semanas: {símbolo: [fecha, hora]}. Sirve para contrastar a Yahoo,
    que a veces se salta un trimestre (p. ej. FedEx: Yahoo daba febrero y presentaba el 16 de diciembre)."""
    res = {}
    for k in range(0, 126, 7):
        d1, d2 = hoy + timedelta(days=k), hoy + timedelta(days=k + 6)
        try:
            j = json.loads(urllib.request.urlopen("https://finnhub.io/api/v1/calendar/earnings?from=%s&to=%s&token=%s" % (d1, d2, FH_KEY), timeout=30).read().decode())
        except Exception as ex:
            print("finnhub calendario ERROR", d1, ex, file=sys.stderr)
            continue
        for x in j.get("earningsCalendar") or []:
            sym, f = x.get("symbol"), x.get("date")
            if sym and f and (sym not in res or f < res[sym][0]):
                res[sym] = [f, x.get("hour") or ""]
        time.sleep(1.1)   # límite gratuito: 60 consultas por minuto
    return res


def calendario(uni):
    hoy = datetime.now(timezone.utc).date()
    out = []
    fh = fechas_finnhub(hoy)
    print("finnhub calendario:", len(fh))
    for u in uni:
        try:
            cal = yf.Ticker(u["s"]).calendar or {}
        except Exception:
            continue
        fechas = [f for f in (cal.get("Earnings Date") or []) if hasattr(f, "isoformat")]
        fy = fechas[0] if fechas and hoy <= fechas[0] and (fechas[0] - hoy).days <= 120 else None
        ff = fh.get(u["s"]) if "." not in u["s"] else None   # Finnhub solo para símbolos de EE. UU. (sin sufijo de bolsa)
        ffd = datetime.strptime(ff[0], "%Y-%m-%d").date() if ff else None
        if not fy and not ffd:
            continue
        # si discrepan, la más próxima: un calendario puede saltarse un trimestre, pero nadie anuncia resultados que no tocan
        f = min(x for x in (fy, ffd) if x)
        fuentes = [n for n, x in (("Yahoo", fy), ("Finnhub", ffd)) if x == f]
        out.append({"empresa": u["nombre"], "isin": u["isin"], "simbolo": u["s"], "base": u["base"], "tam": u["tam"], "fecha": f.isoformat(),
                    "rango": len(fechas) > 1 and fy == f, "fuentes": fuentes, "discrepa": bool(fy and ffd and fy != ffd),
                    "hora": (ff[1] if ff and ffd == f else ""), "bpa_est": cal.get("Earnings Average"), "ingresos_est": cal.get("Revenue Average")})
        time.sleep(0.05)
    out.sort(key=lambda x: (x["fecha"], -x["tam"]))
    return out


def main():
    uni = universo()
    print("universo:", len(uni))
    ahora = datetime.now(timezone.utc)
    cambios = movimientos(uni)
    print("cambios:", len(cambios))
    dest = noticias(uni, cambios)
    print("destacadas:", len(dest))
    grandes = sorted(([u, cambios[u["s"]]] for u in uni if u["s"] in cambios and u["tam"] == 6 or (u["base"] and u["s"] in cambios)), key=lambda x: -abs(x[1][0]))[:12]
    mov = [{"empresa": u["nombre"], "isin": u["isin"], "simbolo": u["s"], "base": u["base"], "cambio": c[0], "dia": c[1]} for u, c in grandes]
    sal = {"actualizado": ahora.isoformat(timespec="minutes"), "universo": len(uni), "destacadas": dest, "movimientos": mov, "generales": generales(),
           "fuentes": {"noticias": "Yahoo Finance (solo medios de referencia)", "generales": "Finnhub (Reuters, CNBC, Bloomberg)", "universo": "FinanceDatabase: acciones Mega y Large cap + tu base"}}
    with open(os.path.join(DATOS, "mercado.json"), "w", encoding="utf-8") as f:
        json.dump(sal, f, ensure_ascii=False, indent=1)
    prev = leer("calendario_global.json", {})
    if os.environ.get("FORZAR") == "1" or not prev.get("actualizado") or ahora - datetime.fromisoformat(prev["actualizado"]) > timedelta(hours=20):
        cal = calendario(uni)
        with open(os.path.join(DATOS, "calendario_global.json"), "w", encoding="utf-8") as f:
            json.dump({"actualizado": ahora.isoformat(timespec="minutes"), "eventos": cal,
                       "fuente": "Yahoo Finance y, en EE. UU., contrastado con Finnhub (si discrepan, la fecha más próxima) · fuera de EE. UU. la fecha suele ser estimada"}, f, ensure_ascii=False, separators=(",", ":"))
        print("calendario:", len(cal))
    for x in dest[:12]:
        print(" ", x["puntos"], x["tipo"], x["empresa"], "|", x["titulo"][:90], "|", x["medio"], x["cambio"])


if __name__ == "__main__":
    main()
