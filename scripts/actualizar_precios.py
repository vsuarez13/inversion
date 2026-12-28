"""Descarga precios de índices, futuros y empresas de la base (Yahoo Finance vía yfinance)
y los guarda en data/precios/<id>.json para los gráficos de la web.
Lo ejecuta GitHub Actions de forma programada (.github/workflows/datos.yml)."""
import json, math, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone, timedelta

import yfinance as yf

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
SALIDA = os.path.join(DATOS, "precios")
os.makedirs(SALIDA, exist_ok=True)


def leer(nombre, defecto):
    try:
        with open(os.path.join(DATOS, nombre), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return defecto


def serie(df):
    out = []
    if df is None or df.empty:
        return out
    for ts, fila in df.iterrows():
        v = fila.get("Close")
        if v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        out.append([int(ts.timestamp()), round(float(v), 4)])
    return out


def descargar(simbolo, isin=None):
    t = yf.Ticker(simbolo)
    df_d = t.history(period="10y", interval="1d", auto_adjust=False)
    diario = serie(df_d)
    if not diario:
        raise RuntimeError("sin datos diarios")
    import pandas as pd
    try:  # los fondos (sin cotización continua) no tienen datos intradía: se usa el valor liquidativo diario
        df_i = t.history(period="1d", interval="5m", prepost=False)
    except Exception:
        df_i = pd.DataFrame()
    intradia = serie(df_i)
    try:
        semana = serie(t.history(period="5d", interval="30m", prepost=False))
    except Exception:
        semana = []
    tz = df_d.index.tz
    # A veces a la serie diaria de Yahoo le faltan sesiones recientes (le pasó a SanDisk: saltaba del 19 al 27 de noviembre).
    # Se rellenan con el último precio de cada día de la serie horaria del último mes.
    try:
        df_h = t.history(period="1mo", interval="1h", prepost=False)
        dias_d = {ts.date() for ts in df_d.index}
        nuevos = {}
        for ts, c in df_h["Close"].dropna().items():
            dl = ts.tz_convert(tz).date()
            if dl not in dias_d:
                nuevos[dl] = float(c)
        if nuevos:
            import pandas as pd
            for dl, c in nuevos.items():
                diario.append([int(pd.Timestamp(dl).tz_localize(tz).timestamp()), round(c, 4)])
            diario.sort(key=lambda x: x[0])
            print("  huecos diarios rellenados", simbolo, sorted(str(x) for x in nuevos))
    except Exception as ex:
        print("  sin serie horaria", simbolo, ex)
    ultimo = intradia[-1][1] if intradia else diario[-1][1]
    ultima_hora = intradia[-1][0] if intradia else diario[-1][0]
    divisa, fi = None, {}
    try:
        fi = t.fast_info
        divisa = fi.get("currency")
    except Exception:
        pass
    # cierre anterior: el que publica Yahoo en la cotización (regularMarketPreviousClose); si no lo da, el último cierre diario anterior a la sesión
    dia_sesion = (df_i.index[-1] if not df_i.empty else df_d.index[-1]).tz_convert(tz).date()
    previos = [v for ts, v in diario if datetime.fromtimestamp(ts, timezone.utc).astimezone(tz).date() < dia_sesion] if tz else []
    cierre_anterior, cot = None, {}
    try:  # la cotización de Yahoo (la misma que muestra su web); fast_info se calcula con la serie diaria y podría heredar sus huecos
        cot = t.info or {}
        pc = cot.get("regularMarketPreviousClose") or cot.get("previousClose")
        # en los futuros Yahoo cambia de «sesión» al reabrir (domingo noche): ahí vale más el cierre diario anterior
        cierre_anterior = round(float(pc), 4) if pc and not simbolo.endswith("=F") else None
    except Exception:
        pass
    if cierre_anterior is None and previos:
        cierre_anterior = round(previos[-1], 4)
    # si la vela diaria de ese día no recoge el cierre oficial (pasa en medias sesiones: Yahoo la deja a medias), se corrige con el oficial
    if cierre_anterior and tz and not simbolo.endswith("=F"):
        for p in reversed(diario):
            if datetime.fromtimestamp(p[0], timezone.utc).astimezone(tz).date() < dia_sesion:
                if abs(p[1] / cierre_anterior - 1) < 0.15:
                    p[1] = cierre_anterior
                break
        previos = [v for ts, v in diario if datetime.fromtimestamp(ts, timezone.utc).astimezone(tz).date() < dia_sesion]
    # momento de ese cierre anterior (para convertirlo a euros con el tipo de cambio de ese día)
    t_previos = [ts for ts, v in diario if datetime.fromtimestamp(ts, timezone.utc).astimezone(tz).date() < dia_sesion] if tz else []
    t_cierre_anterior = t_previos[-1] if t_previos else None
    try:  # el último precio oficial (incluye el cierre aunque falte la última vela de 5 minutos)
        lp = cot.get("regularMarketPrice") or fi.get("lastPrice")
        if lp and intradia:
            ultimo = round(float(lp), 4)
    except Exception:
        pass
    huecos = [round((b[0] - a[0]) / 86400) for a, b in zip(diario[-16:], diario[-15:])]
    control = {"yahoo_precio": cot.get("regularMarketPrice"), "yahoo_cambio": cot.get("regularMarketChange"),
               "yahoo_prev": cot.get("regularMarketPreviousClose"), "cierre_serie": round(previos[-1], 4) if previos else None,
               "hueco_dias": max(huecos) if huecos else 0, "hueco_hasta": diario[-1][0] if diario else None,
               "salto_diario": round((diario[-1][1] / diario[-2][1] - 1) * 100, 2) if len(diario) > 1 and diario[-2][1] else None,
               "futuro": simbolo.endswith("=F"), "fondo": (cot.get("quoteType") or "").upper() == "MUTUALFUND"}
    fuente = "Yahoo Finance"
    if control["fondo"] and simbolo.startswith("0P") and tz is not None:
        # Yahoo tarda a veces un día entero en publicar el valor liquidativo; Morningstar (el código 0P… es su identificador) lo da antes
        try:
            nuevos = valor_liquidativo_ms(simbolo.split(".")[0], divisa or "EUR")
            if isin:   # la ficha del ISIN en Morningstar puede ir por delante (otro identificador de la misma clase): se usa si es más reciente
                try:
                    u = ultimo_ms_isin(isin, divisa or "EUR")
                    if u and (not nuevos or u[0] > nuevos[-1][0]):
                        nuevos.append(u)
                except Exception as ex:
                    print("  sin ficha Morningstar", isin, ex)
            dias = {datetime.fromtimestamp(ts, timezone.utc).astimezone(tz).date() for ts, v in diario}
            import pandas as pd
            add = [[int(pd.Timestamp(d).tz_localize(tz).timestamp()), v] for d, v in nuevos if d not in dias and (not diario or pd.Timestamp(d).tz_localize(tz).timestamp() > diario[-1][0])]
            if add:
                diario.extend(add); diario.sort(key=lambda x: x[0])
                ultimo, ultima_hora = diario[-1][1], diario[-1][0]
                cierre_anterior, t_cierre_anterior = diario[-2][1], diario[-2][0]
                fuente = "Morningstar / Yahoo Finance"
                print("  valor liquidativo de Morningstar", simbolo, [(str(d), v) for d, v in nuevos][-2:])
        except Exception as ex:
            print("  sin Morningstar", simbolo, ex)
    return {
        "control": control,
        "simbolo": simbolo, "divisa": divisa, "ultimo": ultimo, "cierre_anterior": cierre_anterior, "t_cierre_anterior": t_cierre_anterior,
        "ultima_hora": ultima_hora, "intradia": intradia, "semana": semana, "diario": diario,
        "fuente": fuente, "url": "https://finance.yahoo.com/quote/" + simbolo,
    }


def ultimo_ms_isin(isin, moneda):
    """(fecha, valor) del último valor liquidativo de la ficha de Morningstar de ese ISIN, si está en la moneda del fondo."""
    import json as _j
    url = ("https://lt.morningstar.com/api/rest.svc/9vehuxllxs/security/screener?page=1&pageSize=5&outputType=json"
           "&securityDataPoints=SecId%%7CIsin%%7CClosePrice%%7CClosePriceDate%%7CCurrency&term=%s&universeIds=FOESP%%24%%24ALL") % isin
    r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (uso personal)"}), timeout=20)
    for f in _j.loads(r.read().decode("utf-8")).get("rows", []):
        if f.get("Isin") == isin and f.get("ClosePrice") and f.get("ClosePriceDate") and (f.get("Currency") or moneda) == moneda:
            return (datetime.strptime(f["ClosePriceDate"][:10], "%Y-%m-%d").date(), round(float(f["ClosePrice"]), 4))
    return None


def valor_liquidativo_ms(secid, moneda):
    """Últimos valores liquidativos diarios de Morningstar [(fecha, valor)] en la moneda del fondo."""
    import urllib.request, json as _j
    desde = (datetime.now(timezone.utc) - timedelta(days=12)).date().isoformat()
    url = ("https://lt.morningstar.com/api/rest.svc/timeseries_price/9vehuxllxs?id=%s%%5D2%%5D0%%5DFOESP%%24%%24ALL&currencyId=%s"
           "&idtype=Morningstar&frequency=daily&startDate=%s&outputType=COMPACTJSON") % (secid, moneda, desde)
    r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (uso personal)"}), timeout=20)
    datos = _j.loads(r.read().decode("utf-8") or "[]")
    return [(datetime.fromtimestamp(t / 1000, timezone.utc).date(), round(float(v), 4)) for t, v in datos if v is not None]


FX = {}  # caché de tipos de cambio: moneda -> (diario, intradia, semana) como listas [t, unidades por 1 EUR]


def fx(moneda):
    if moneda not in FX:
        t = yf.Ticker("EUR" + moneda + "=X")
        FX[moneda] = (serie(t.history(period="10y", interval="1d")), serie(t.history(period="5d", interval="5m")),
                      serie(t.history(period="1mo", interval="30m")))
    return FX[moneda]


def a_euros(puntos, tasas, respaldo):
    """Divide cada precio por el tipo EUR/moneda vigente en ese momento (el último conocido antes)."""
    out, j, tasa = [], 0, None
    for t, v in puntos:
        while j < len(tasas) and tasas[j][0] <= t:
            tasa = tasas[j][1]
            j += 1
        r = tasa or respaldo
        out.append([t, round(v / r, 4)])
    return out


def convertir(d):
    moneda, factor = d.get("divisa") or "EUR", 1.0
    if moneda in ("GBp", "GBX"):
        moneda, factor = "GBP", 0.01
    if moneda == "ILA":
        moneda, factor = "ILS", 0.01
    d["moneda_original"] = d.get("divisa")
    d["ultimo_original"], d["cierre_anterior_original"] = d["ultimo"], d["cierre_anterior"]
    if moneda == "EUR":
        d["divisa"] = "EUR"
        return d
    dia, intra, sem = fx(moneda)
    ultima_tasa = (intra or dia)[-1][1]
    for k in ("diario", "intradia", "semana"):
        d[k] = [[t, v * factor] for t, v in d[k]]
    d["diario"] = a_euros(d["diario"], dia, ultima_tasa)
    d["semana"] = a_euros(d["semana"], sem or dia, ultima_tasa)
    d["intradia"] = a_euros(d["intradia"], intra or dia, ultima_tasa)
    # último precio y cierre anterior: los oficiales de Yahoo, cada uno al tipo de cambio de su momento
    ult = d["ultimo"] * factor
    d["ultimo"] = round(ult / ultima_tasa, 4)   # precio de ahora al tipo de cambio de ahora (con o sin datos intradía)
    if d["intradia"]:
        d["intradia"][-1][1] = d["ultimo"]
    elif d["diario"] and d.get("ultima_hora") and d["diario"][-1][0] >= d["ultima_hora"] - 86400:
        d["diario"][-1][1] = d["ultimo"]
    if d["cierre_anterior"] is not None:
        tc = d.get("t_cierre_anterior")
        # el cierre de ese día: tipo de cambio del final de esa jornada (hasta ~20 h después del inicio del día)
        tasa = next((v for t, v in reversed(dia) if tc is not None and t <= tc + 20 * 3600), ultima_tasa)
        d["cierre_anterior"] = round(d["cierre_anterior"] * factor / tasa, 4)
    d["tipo_cambio"] = {"par": "EUR/" + moneda, "valor": ultima_tasa, "anterior": locals().get("tasa")}
    d["divisa"] = "EUR"
    return d


def guardar(id_, datos):
    datos["id"] = id_
    datos["actualizado"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with open(os.path.join(SALIDA, id_ + ".json"), "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))


# ---------- LS Exchange (la bolsa de Trade Republic; web pública ls-tc.de, sin API oficial) ----------
LS = "https://www.ls-tc.de"
LS_H = {"User-Agent": "Mozilla/5.0 (uso personal)", "Accept": "application/json", "X-Requested-With": "XMLHttpRequest"}


def ls_json(ruta):
    r = urllib.request.urlopen(urllib.request.Request(LS + ruta, headers=LS_H), timeout=25)
    return json.loads(r.read().decode("utf-8"))


def ls_descargar(isin, ids):
    # isin: el código con el que se busca en LS (el vigente: tras un contrasplit puede cambiar, ver «isin_actual» en la ficha).
    # Si no se encontró, se vuelve a buscar una vez al día (antes se guardaba «no está» para siempre y un ISIN nuevo nunca aparecía).
    hoy = datetime.now(timezone.utc).date().isoformat()
    info = ids.get(isin)
    if not (info and (info.get("id") or info.get("buscado") == hoy)):
        res = ls_json("/_rpc/json/.lstc/instrument/search/main?localeId=2&q=" + urllib.parse.quote(isin)) or []
        r = next((x for x in res if x.get("isin") == isin), None)
        ids[isin] = {"id": r["instrumentId"], "link": r.get("link")} if r else {"id": None, "buscado": hoy}
        info = ids[isin]
    if not info.get("id"):
        return None
    j = ls_json("/_rpc/json/instrument/chart/dataForInstrument?instrumentId=%s&marketId=1&quotetype=mid&series=intraday,history&localeId=2" % info["id"])
    ser = j.get("series") or {}
    # LS da las horas como «hora de Alemania escrita como si fuera UTC» (19:51 cuando en Madrid son las 18:51): se pasan a UTC real
    from zoneinfo import ZoneInfo
    berlin = ZoneInfo("Europe/Berlin")
    real = lambda ms: int(datetime.fromtimestamp(ms / 1000, timezone.utc).replace(tzinfo=berlin).timestamp())
    intradia = [[real(t), round(float(v), 4)] for t, v in (ser.get("intraday") or {}).get("data", []) if v is not None]
    diario = [[real(t), round(float(v), 4)] for t, v in (ser.get("history") or {}).get("data", []) if v is not None]
    if not diario and not intradia:
        return None
    previo = next((p.get("value") for p in (j.get("info") or {}).get("plotlines", []) if p.get("id") == "previousDay"), None)
    hace7 = (intradia[-1][0] if intradia else diario[-1][0]) - 7 * 86400
    corte = intradia[0][0] if intradia else 10 ** 12
    semana = [p for p in diario if hace7 <= p[0] < corte] + intradia
    ultimo = intradia[-1] if intradia else diario[-1]
    return {"simbolo": "LS:" + str(info["id"]), "divisa": "EUR", "moneda_original": "EUR", "ultimo": ultimo[1], "ultimo_original": ultimo[1],
            "cierre_anterior": previo, "cierre_anterior_original": previo, "ultima_hora": ultimo[0],
            "intradia": intradia, "semana": semana, "diario": diario[-2600:], "fuente": "LS Exchange",
            "url": LS + (info.get("link") or "/de/"), "bolsa": "ls"}


# ---------- Tradegate (la otra bolsa de Trade Republic, en Berlín) ----------
# Trade Republic usa Tradegate cuando LS Exchange no cotiza un valor (p. ej., Amper tras su cambio de ISIN).
# Su web solo da el precio del momento (refresh.php, JSON público), no el intradía: cada pasada del bot añade un punto
# y el gráfico del día se va formando; para rangos largos se usa el histórico de su bolsa (Yahoo).
TG = "https://www.tradegatebsx.com"


def tg_num(v):
    if v in (None, "", "-"):
        return None
    try:
        return float(str(v).replace(".", "").replace(",", ".")) if isinstance(v, str) and "," in v else float(v)
    except ValueError:
        return None


def tg_descargar(isin, isin_ficha):
    r = urllib.request.urlopen(urllib.request.Request(TG + "/refresh.php?isin=" + urllib.parse.quote(isin), headers={"User-Agent": "Mozilla/5.0 (uso personal)"}), timeout=20)
    j = json.loads(r.read().decode("utf-8"))
    bid, ask, last, cierre = tg_num(j.get("bid")), tg_num(j.get("ask")), tg_num(j.get("last")), tg_num(j.get("close"))
    precio = round((bid + ask) / 2, 4) if bid and ask else last
    if not precio or not cierre:
        return None
    from zoneinfo import ZoneInfo
    berlin = ZoneInfo("Europe/Berlin")
    ahora = datetime.now(timezone.utc)
    dia = ahora.astimezone(berlin).date()
    # se sigue la serie de hoy guardada en la pasada anterior (solo si ya era de Tradegate)
    previo = leer("precios/" + isin_ficha + "_ls.json", {})
    intradia = [p for p in (previo.get("intradia") or []) if previo.get("bolsa") == "tradegate" and datetime.fromtimestamp(p[0], timezone.utc).astimezone(berlin).date() == dia]
    t = int(ahora.timestamp())
    if 8 <= ahora.astimezone(berlin).hour < 22 and (not intradia or t - intradia[-1][0] >= 120):
        intradia.append([t, precio])
    yh = leer("precios/" + isin_ficha + ".json", {})
    diario = [p for p in (yh.get("diario") or []) if datetime.fromtimestamp(p[0], timezone.utc).astimezone(berlin).date() < dia]
    corte = intradia[0][0] if intradia else t
    semana = [p for p in (yh.get("semana") or []) if p[0] < corte and p[0] >= corte - 7 * 86400] + intradia
    return {"simbolo": "TG:" + isin, "divisa": "EUR", "moneda_original": "EUR", "ultimo": precio, "ultimo_original": precio,
            "cierre_anterior": cierre, "cierre_anterior_original": cierre, "ultima_hora": intradia[-1][0] if intradia else previo.get("ultima_hora") or t,
            "intradia": intradia, "semana": semana, "diario": diario, "fuente": "Tradegate", "bolsa": "tradegate",
            "url": TG + "/orderbuch.php?isin=" + isin, "historico_de": "su bolsa (Yahoo Finance)",
            "tradegate": {"compra": bid, "venta": ask, "ultimo_cruce": last, "cambio_pct": tg_num(j.get("delta")), "operaciones": j.get("executions"), "isin": isin}}


# ---------- Composición de ETF y fondos (Yahoo Finance) ----------
SECTORES_ES = {"technology": "Tecnología", "financial_services": "Financiero", "healthcare": "Salud", "consumer_cyclical": "Consumo cíclico",
               "consumer_defensive": "Consumo básico", "industrials": "Industria", "communication_services": "Comunicaciones", "energy": "Energía",
               "utilities": "Utilities", "realestate": "Inmobiliario", "basic_materials": "Materiales"}


def composicion(sym):
    fd = yf.Ticker(sym).funds_data
    top = []
    try:
        th = fd.top_holdings
        if th is not None and not th.empty:
            for s, fila in th.iterrows():
                top.append({"simbolo": s, "nombre": fila.get("Name"), "peso": round(float(fila.get("Holding Percent")) * 100, 2)})
    except Exception:
        pass
    sect = {}
    try:
        sect = {SECTORES_ES.get(k, k): round(v * 100, 2) for k, v in (fd.sector_weightings or {}).items() if v}
    except Exception:
        pass
    if not top and not sect:
        return None
    return {"top": top, "sectores": dict(sorted(sect.items(), key=lambda x: -x[1])), "fecha": datetime.now(timezone.utc).date().isoformat(),
            "fuente": {"nombre": "Yahoo Finance · composición (top 10)", "url": "https://finance.yahoo.com/quote/" + sym + "/holdings"}}


# ---------- Opinión de analistas (Yahoo Finance: recuento por recomendación y precio objetivo) ----------
CLAVES = ["strongBuy", "buy", "hold", "sell", "strongSell"]


def analistas_yahoo(sym):
    t = yf.Ticker(sym)
    filas = t.recommendations_summary
    if filas is None or filas.empty:
        return None
    hist = [{"periodo": str(f["period"]), **{k: int(f[k]) for k in CLAVES}} for f in filas.to_dict("records")]
    info = t.info or {}
    return {"actual": hist[0], "historico": hist, "n": info.get("numberOfAnalystOpinions"),
            "media": info.get("recommendationMean"), "clave": info.get("recommendationKey"),
            "objetivo": {"media": info.get("targetMeanPrice"), "alto": info.get("targetHighPrice"), "bajo": info.get("targetLowPrice"),
                         "mediana": info.get("targetMedianPrice"), "moneda": info.get("currency")},
            "precio": info.get("currentPrice") or info.get("regularMarketPrice"),
            "fecha": datetime.now(timezone.utc).isoformat(timespec="minutes"),
            "fuente": {"nombre": "Yahoo Finance · análisis de analistas", "url": "https://finance.yahoo.com/quote/" + sym + "/analysis"}}


def refrescar_analistas():
    ruta = os.path.join(DATOS, "analistas.json")
    todo = leer("analistas.json", {})
    ahora = datetime.now(timezone.utc)
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo") in ("etf", "fondo") or not e.get("yahoo"):
                continue
            prev = todo.get(isin)
            if not FORZAR and prev and ahora - datetime.fromisoformat(prev["fecha"]) < timedelta(hours=20):
                continue
            try:
                a = analistas_yahoo(e["yahoo"])
                if a:
                    todo[isin] = a
                    print("analistas", isin, a["actual"])
            except Exception as ex:
                print("analistas ERROR", isin, ex, file=sys.stderr)
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump(todo, f, ensure_ascii=False, indent=1)


FORZAR = os.environ.get("FORZAR") == "1"   # botón «Actualizar todo» de la web


def refrescar_fichas():
    """Renueva cada día (o al pulsar «Actualizar todo») los ratios de las fichas automáticas."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from anadir_empresa import ficha, conservar_notas
    ruta = os.path.join(DATOS, "empresas_auto.json")
    auto = leer("empresas_auto.json", {"empresas": {}})
    hoy, hechas = datetime.now(timezone.utc).date(), []
    for isin, e in list(auto["empresas"].items()):
        f0 = (e.get("fuentes") or {}).get("yf", {}).get("fecha")
        if not FORZAR and f0 and f0 >= hoy.isoformat():   # una vez al día, como la tabla de Yahoo
            continue
        try:
            n = conservar_notas(ficha(isin, e["yahoo"]), e)
            if e.get("composicion") and not n.get("composicion"):
                n["composicion"] = e["composicion"]
            auto["empresas"][isin] = n
            hechas.append(isin)
            print("ficha renovada", isin)
        except Exception as ex:
            print("ficha ERROR", isin, ex, file=sys.stderr)
        time.sleep(1)
    if hechas:
        with open(ruta, "w", encoding="utf-8") as f:
            json.dump(auto, f, ensure_ascii=False, indent=1)
    # Fichas revisadas: sus ratios también salen a diario de la misma tabla de Yahoo (las notas y el resto siguen siendo manuales)
    ruta_ry = os.path.join(DATOS, "ratios_yahoo.json")
    ry = leer("ratios_yahoo.json", {})
    for isin, e in leer("empresas.json", {"empresas": {}})["empresas"].items():
        if e.get("tipo") or not e.get("yahoo"):
            continue
        if not FORZAR and (ry.get(isin) or {}).get("fecha", "") >= hoy.isoformat():
            continue
        try:
            n = ficha(isin, e["yahoo"])
            if n.get("calculados"):   # solo si se pudo leer la tabla de la página
                ry[isin] = {"ratios": n["ratios"], "calculados": n["calculados"], "fuente": n["fuentes"]["yf"], "fecha": hoy.isoformat(), "control_per": n.get("control_per"),
                            "negociacion": n.get("negociacion")}
                hechas.append(isin)
                print("ratios Yahoo", isin)
        except Exception as ex:
            print("ratios Yahoo ERROR", isin, ex, file=sys.stderr)
        time.sleep(1)
    with open(ruta_ry, "w", encoding="utf-8") as f:
        json.dump(ry, f, ensure_ascii=False, indent=1)
    return hechas


# ---------- Agenda: fechas de resultados, dividendos y noticias de resultados (Yahoo Finance) ----------
import re
MEDIOS_FIABLES = ["reuters", "investing.com", "bloomberg", "business wire", "globenewswire", "pr newswire", "europa press", "associated press",
                  "financial times", "marketwatch", "barron", "cnbc", "wall street journal", "dow jones", "the guardian", "yahoo finance", "afp", "efe"]
TEMA = re.compile(r"earnings|results|quarter|\bq[1-4]\b|guidance|outlook|forecast|target|dividend|capital markets|investor day|profit|revenue|sales|"
                  r"buyback|beneficio|resultados|dividendo|ventas|ingresos|objetivos|previsi", re.I)


def fecha_txt(v):
    try:
        return v.isoformat()
    except Exception:
        return str(v) if v is not None else None


def agenda_empresa(isin, e):
    t = yf.Ticker(e["yahoo"])
    info = t.info or {}
    moneda = info.get("financialCurrency") or info.get("currency")
    out = {"nombre": e["nombre"], "yahoo": e["yahoo"], "moneda": moneda, "proximos": [], "historico": [], "noticias": [],
           "fuente": {"nombre": "Yahoo Finance · calendario", "url": "https://finance.yahoo.com/quote/" + e["yahoo"] + "/"}}
    cal = {}
    try:
        cal = t.calendar or {}
    except Exception:
        pass
    ahora = datetime.now(timezone.utc)
    try:
        ed = t.get_earnings_dates(limit=12)
        if ed is not None:
            for f, fila in ed.iterrows():
                fu = f.to_pydatetime().astimezone(timezone.utc)
                num = lambda k: (None if fila.get(k) != fila.get(k) or fila.get(k) is None else round(float(fila.get(k)), 4))
                d = {"fecha": fu.isoformat(timespec="minutes"), "bpa_est": num("EPS Estimate"), "bpa_real": num("Reported EPS"), "sorpresa": num("Surprise(%)")}
                if fu > ahora:
                    loc = f.to_pydatetime()
                    d["tipo"] = "resultados"
                    d["hora_estimada"] = loc.hour == 11 and loc.minute == 0   # Yahoo pone 11:00 (Nueva York) cuando aún no hay hora oficial
                    if fu.date().isoformat() == fecha_txt((cal.get("Earnings Date") or [None])[0]):
                        d["ingresos_est"] = cal.get("Revenue Average"); d["bpa_alto"] = cal.get("Earnings High"); d["bpa_bajo"] = cal.get("Earnings Low")
                    out["proximos"].append(d)
                elif d["bpa_real"] is not None:
                    out["historico"].append(d)
    except Exception as ex:
        print("agenda fechas ERROR", isin, ex, file=sys.stderr)
    out["proximos"].sort(key=lambda x: x["fecha"])
    out["proximos"] = out["proximos"][:2]
    out["historico"] = out["historico"][:4]
    for clave, tipo in (("Ex-Dividend Date", "ex_dividendo"), ("Dividend Date", "pago_dividendo")):
        if cal.get(clave):
            out["proximos"].append({"tipo": tipo, "fecha": fecha_txt(cal[clave]), "dividendo": info.get("dividendRate") or info.get("lastDividendValue")})
    nombre_corto = re.split(r"[ ,.]", e["nombre"])[0].lower()
    try:
        for n in (t.news or [])[:30]:
            c = n.get("content") or n
            medio = ((c.get("provider") or {}).get("displayName") or "")
            tit, res = c.get("title") or "", c.get("summary") or ""
            url = ((c.get("canonicalUrl") or {}).get("url") or (c.get("clickThroughUrl") or {}).get("url") or "")
            if not url.startswith("https://") or not any(m in medio.lower() for m in MEDIOS_FIABLES):
                continue
            if nombre_corto not in (tit + " " + res).lower() and e["yahoo"].split(".")[0].lower() not in tit.lower():
                continue
            if not TEMA.search(tit + " " + res):
                continue
            out["noticias"].append({"titulo": tit, "resumen": res[:400], "fecha": c.get("pubDate"), "medio": medio, "url": url})
    except Exception as ex:
        print("agenda noticias ERROR", isin, ex, file=sys.stderr)
    return out


def refrescar_agenda():
    ruta = os.path.join(DATOS, "agenda.json")
    ag = leer("agenda.json", {"empresas": {}})
    ahora = datetime.now(timezone.utc)
    if not FORZAR and ag.get("actualizado") and ahora - datetime.fromisoformat(ag["actualizado"]) < timedelta(hours=20):
        return
    nuevo = {}
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo") in ("etf", "fondo") or not e.get("yahoo") or isin in nuevo:
                continue
            try:
                nuevo[isin] = agenda_empresa(isin, e)
                print("agenda", isin, len(nuevo[isin]["proximos"]), len(nuevo[isin]["noticias"]))
            except Exception as ex:
                print("agenda ERROR", isin, ex, file=sys.stderr)
                if isin in ag.get("empresas", {}):
                    nuevo[isin] = ag["empresas"][isin]
            time.sleep(1)
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump({"actualizado": ahora.isoformat(timespec="minutes"), "empresas": nuevo}, f, ensure_ascii=False, indent=1)


# ---------- Competidores: las mayores empresas de la misma industria y región (lista de Damodaran), ratios de la tabla de Yahoo ----------
def refrescar_competidores():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from anadir_empresa import pagina_yahoo, ratios_desde_pagina
    mapa = leer("damodaran_mapa.json", None)
    pares = leer("damodaran_pares.json", None)
    if not mapa or not pares:
        return
    ruta = os.path.join(DATOS, "competidores.json")
    comp = leer("competidores.json", {})
    hoy = datetime.now(timezone.utc).date()
    cache = {}
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo") or isin not in mapa["isin"]:
                continue
            prev = comp.get(isin)
            if not FORZAR and prev and (hoy - datetime.fromisoformat(prev["fecha"]).date()) < timedelta(days=7):
                continue
            ii, ri = mapa["isin"][isin]
            ind, reg = mapa["industrias"][ii], mapa["regiones"][ri]
            candidatos = [p for p in pares.get(ind + "|" + reg, []) if p[1] != isin][:6]
            lista = []
            for nombre, pis, sym, tam in candidatos:
                try:
                    if sym not in cache:
                        pg = pagina_yahoo(sym)
                        cache[sym] = ratios_desde_pagina(pg) if pg else None
                        time.sleep(1)
                    if cache[sym]:
                        lista.append({"nombre": nombre, "isin": pis, "simbolo": sym, "ratios": cache[sym]})
                except Exception as ex:
                    print("competidor ERROR", sym, ex, file=sys.stderr)
            comp[isin] = {"industria": ind, "region": reg, "fecha": hoy.isoformat(), "lista": lista,
                          "fuente": {"nombre": "Yahoo Finance · tabla «Statistics» de cada empresa", "url": "https://finance.yahoo.com/"}}
            print("competidores", isin, ind, reg, len(lista))
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump(comp, f, ensure_ascii=False, indent=1)


def refrescar_composiciones():
    ruta = os.path.join(DATOS, "empresas_auto.json")
    auto = leer("empresas_auto.json", {"empresas": {}})
    cambio, hoy = False, datetime.now(timezone.utc).date()
    for isin, e in auto["empresas"].items():
        if e.get("tipo") not in ("etf", "fondo"):
            continue
        c = e.get("composicion")
        if not FORZAR and c and (hoy - datetime.fromisoformat(c["fecha"]).date()) < timedelta(days=7):
            continue
        try:
            n = composicion(e["yahoo"])
            if n:
                e["composicion"], cambio = n, True
                print("composición", isin)
        except Exception as ex:
            print("composición ERROR", isin, ex, file=sys.stderr)
    if cambio:
        with open(ruta, "w", encoding="utf-8") as f:
            json.dump(auto, f, ensure_ascii=False, indent=1)


# ---------- Comprobación automática: ¿cuadran nuestras cifras con las de Yahoo? ----------
def es(v, signo=False, dec=2):
    t = ("%+." if signo else "%.") + str(dec) + "f"
    return (t % v).replace(".", ",")


def fes(iso):
    try:
        return datetime.fromisoformat(iso[:10]).strftime("%d/%m/%Y")
    except Exception:
        return iso


def verificar(errores):
    ahora = datetime.now(timezone.utc)
    avisos, n_series, n_fichas = {}, 0, 0
    def av(k, txt):
        avisos.setdefault(k, []).append(txt)
    precios = {}
    for nombre in os.listdir(SALIDA):
        if nombre.startswith("_") or not nombre.endswith(".json"):
            continue
        try:
            precios[nombre[:-5]] = json.load(open(os.path.join(SALIDA, nombre), encoding="utf-8"))
        except Exception:
            av(nombre[:-5], "El archivo de precios está dañado.")
    for id_, d in precios.items():
        if id_.endswith("_ls"):
            continue
        n_series += 1
        c = d.get("control") or {}
        uo, po = d.get("ultimo_original"), d.get("cierre_anterior_original")
        # 1. % del día frente al cambio que publica Yahoo en su cotización
        if not c.get("futuro") and not c.get("fondo") and c.get("yahoo_cambio") is not None and uo and po:
            if abs((uo - po) - c["yahoo_cambio"]) > 0.002 * uo + 1e-9:
                av(id_, "El %% del día no coincide con Yahoo: aquí %s %%, en Yahoo %s %%." % (es((uo / po - 1) * 100, True), es(c["yahoo_cambio"] / (uo - c["yahoo_cambio"]) * 100, True)))
        # 2. la serie diaria debe acabar en el cierre anterior oficial
        if not c.get("futuro") and c.get("yahoo_prev") and c.get("cierre_serie") and abs(c["cierre_serie"] / c["yahoo_prev"] - 1) > 0.01:
            av(id_, "El histórico de Yahoo no cuadra con su cierre anterior oficial (%s frente a %s): puede faltar alguna sesión en el gráfico. El %% del día usa el cierre oficial." % (es(c["cierre_serie"]), es(c["yahoo_prev"])))
        # 3. huecos en el histórico reciente
        if (c.get("hueco_dias") or 0) > 6 and not c.get("fondo"):
            av(id_, "Faltan sesiones en el histórico reciente (hueco de %d días)." % c["hueco_dias"])
        # 4. precio parado
        if d.get("ultima_hora") and ahora.timestamp() - d["ultima_hora"] > 6 * 86400 and not c.get("fondo"):
            av(id_, "Sin precios nuevos desde el %s." % datetime.fromtimestamp(d["ultima_hora"], timezone.utc).strftime("%d/%m/%Y"))
        # 5. salto diario extraordinario (puede ser real o un split)
        if c.get("salto_diario") is not None and abs(c["salto_diario"]) > 35:
            av(id_, "Movimiento de %s %% en una sesión: compruébalo (puede ser real, un split o un error de datos)." % es(c["salto_diario"], True, 1))
        # 6. el paso a euros solo puede añadir el movimiento de la divisa
        tc = d.get("tipo_cambio") or {}
        if uo and po and d.get("ultimo") and d.get("cierre_anterior") and d.get("moneda_original") not in (None, "EUR") and tc.get("valor") and tc.get("anterior"):
            esperado = ((uo / po) * (tc["anterior"] / tc["valor"]) - 1) * 100   # variación en su moneda + movimiento de la divisa
            real = (d["ultimo"] / d["cierre_anterior"] - 1) * 100
            if abs(real - esperado) > 0.3:
                av(id_, "La variación en euros (%s %%) no cuadra con la de su moneda más el tipo de cambio (%s %%)." % (es(real, True), es(esperado, True)))
    # 7. LS Exchange frente a Yahoo (en euros), solo acciones y ETF
    for id_, d in precios.items():
        if id_.endswith("_ls") and id_[:-3] in precios and d.get("ultimo") and precios[id_[:-3]].get("ultimo"):
            dif = (d["ultimo"] / precios[id_[:-3]]["ultimo"] - 1) * 100
            if abs(dif) > 8:
                av(id_[:-3], "El precio en LS Exchange se aleja un %s %% del de su bolsa: puede ser un movimiento fuera de horario o un error." % es(dif, True, 1))
    # 8. ratios: leídos hoy de la tabla «Statistics» de Yahoo
    hoy = ahora.date().isoformat()
    ry = leer("ratios_yahoo.json", {})
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo"):
                continue
            n_fichas += 1
            fecha = (ry.get(isin) or {}).get("fecha") if archivo == "empresas.json" else ((e.get("fuentes") or {}).get("yf") or {}).get("hora", "")[:10]
            if not fecha or fecha < hoy:
                av(isin, "Hoy no se ha podido leer la tabla de ratios de Yahoo; se muestran los del %s." % (fes(fecha) if fecha else "último día disponible"))
            elif archivo == "empresas_auto.json" and not e.get("calculados"):
                av(isin, "Los ratios de esta ficha no salen de la tabla «Statistics» de Yahoo: pide su actualización.")
    # 9. PER de control: capitalización / beneficio neto de la misma tabla de Yahoo frente al PER que publica Yahoo
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo"):
                continue
            src = ry.get(isin) if archivo == "empresas.json" else e
            cp, per = (src or {}).get("control_per"), ((src or {}).get("ratios") or {}).get("per_ttm")
            if cp and per and per > 0 and abs(per / cp["per"] - 1) > 0.10:
                av(isin, "Yahoo publica un PER de %s, pero con su propia capitalización y su beneficio neto de 12 meses sale %s: sus cifras no son coherentes entre sí (suele deberse a cómo suma los beneficios trimestrales). Contrástalo." % (es(per, False, 1) + "x", es(cp["per"], False, 1) + "x"))
    out = {"fecha": ahora.isoformat(timespec="minutes"), "comprobados": {"series": n_series, "fichas": n_fichas},
           "errores": errores, "avisos": avisos}
    with open(os.path.join(DATOS, "verificacion.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("verificación:", n_series, "series,", n_fichas, "fichas,", sum(len(v) for v in avisos.values()), "avisos")
    for k, v in avisos.items():
        print("  AVISO", k, v)


def main():
    trabajos = []
    for i in leer("universo.json", {"indices": []})["indices"]:
        trabajos.append((i["id"], i["mercado"]))
        if i.get("futuro"):
            trabajos.append((i["id"] + "_fut", i["futuro"]))
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("yahoo"):
                trabajos.append((isin, e["yahoo"]))
    errores = []
    for id_, sim in trabajos:
        try:
            guardar(id_, convertir(descargar(sim, id_ if len(id_) == 12 and id_[:2].isalpha() else None)))
            print("ok", id_, sim)
        except Exception as ex:  # un fallo no detiene el resto
            errores.append(f"{id_} ({sim}): {ex}")
            print("ERROR", id_, sim, ex, file=sys.stderr)
        time.sleep(0.5)
    ids = leer("precios/_ls_ids.json", {})
    for archivo in ("empresas.json", "empresas_auto.json"):
        for isin, e in leer(archivo, {"empresas": {}})["empresas"].items():
            if e.get("tipo") == "fondo":
                continue
            try:
                # con «isin_actual» (cambio de código) se usa el nuevo en cuanto LS lo tenga; mientras, el de la ficha
                # una serie de LS que va más de día y medio por detrás de la de Yahoo está parada (p. ej., el ISIN antiguo tras un
                # contrasplit, o una línea que LS casi no cotiza): no se usa, porque mostraría un precio viejo como si fuera actual
                ref = leer("precios/" + isin + ".json", {}).get("ultima_hora") or 0
                fresca = lambda x: x if x and x.get("ultima_hora", 0) >= ref - 36 * 3600 else None
                d = (e.get("isin_actual") and fresca(ls_descargar(e["isin_actual"], ids))) or fresca(ls_descargar(isin, ids))
                if not d:   # LS no lo cotiza: se prueba Tradegate, la otra bolsa que usa Trade Republic
                    try:
                        d = (e.get("isin_actual") and tg_descargar(e["isin_actual"], isin)) or tg_descargar(isin, isin)
                    except Exception as ex:
                        print("Tradegate ERROR", isin, ex, file=sys.stderr)
                if d:
                    guardar(isin + "_ls", d)
                    print("ok", d.get("fuente"), isin)
                elif os.path.exists(os.path.join(SALIDA, isin + "_ls.json")):
                    os.remove(os.path.join(SALIDA, isin + "_ls.json"))
                    print("LS parado o sin datos, se retira", isin)
            except Exception as ex:
                print("LS ERROR", isin, ex, file=sys.stderr)
            time.sleep(1)
    with open(os.path.join(SALIDA, "_ls_ids.json"), "w", encoding="utf-8") as f:
        json.dump(ids, f, ensure_ascii=False, indent=1)
    renovadas = []
    if os.environ.get("SOLO_PRECIOS") != "1":   # el bot «en vivo» solo refresca precios; lo pesado va en la ejecución programada
        renovadas = refrescar_fichas()
        refrescar_composiciones()
        refrescar_analistas()
        refrescar_agenda()
        try:
            refrescar_competidores()
        except Exception as ex:
            print("competidores ERROR", ex, file=sys.stderr)
    try:
        verificar(errores)
    except Exception as ex:
        print("verificación ERROR", ex, file=sys.stderr)
    if FORZAR:
        # fecha de la última actualización manual («Actualizar todo»), para mostrarla en la portada
        with open(os.path.join(RAIZ, "data", "ultima_manual.json"), "w", encoding="utf-8") as f:
            json.dump({"fecha": datetime.now(timezone.utc).isoformat(timespec="seconds"), "fichas_renovadas": len(renovadas)}, f, ensure_ascii=False, indent=1)
        with open(os.path.join(RAIZ, "resultado.txt"), "a", encoding="utf-8") as f:
            f.write("\nActualización completa hecha: %d fichas automáticas renovadas, analistas y composiciones al día." % len(renovadas))
    tasas = {}
    for m in ("USD", "GBP", "JPY", "HKD", "CHF", "SEK", "DKK", "NOK", "CAD", "AUD"):
        try:
            tasas[m] = fx(m)[1][-1][1] if fx(m)[1] else fx(m)[0][-1][1]
        except Exception as ex:
            print("FX error", m, ex, file=sys.stderr)
    with open(os.path.join(SALIDA, "_fx.json"), "w", encoding="utf-8") as f:
        json.dump({"actualizado": datetime.now(timezone.utc).isoformat(timespec="seconds"), "eur_a": tasas,
                   "nota": "Unidades de cada moneda por 1 euro (Yahoo Finance)"}, f, ensure_ascii=False, indent=1)
    estado = {"actualizado": datetime.now(timezone.utc).isoformat(timespec="seconds"), "series": len(trabajos) - len(errores), "errores": errores}
    with open(os.path.join(SALIDA, "_estado.json"), "w", encoding="utf-8") as f:
        json.dump(estado, f, ensure_ascii=False, indent=1)
    if len(errores) == len(trabajos):
        sys.exit("No se pudo descargar ningún precio")


if __name__ == "__main__":
    main()
