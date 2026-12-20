"""Crea automáticamente la ficha de una empresa pedida con el botón «Añadir a mi base»
(una issue de GitHub con el ISIN en el título). Datos de Yahoo Finance vía yfinance.
Guarda la ficha en data/empresas_auto.json y escribe el resultado en resultado.txt."""
import json, os, re, sys
from datetime import date, datetime, timezone

import yfinance as yf

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
SUFIJO = {"ES": "MC", "FR": "PA", "NL": "AS", "BE": "BR", "PT": "LS", "GB": "L", "DE": "DE", "IT": "MI", "CH": "SW",
          "HK": "HK", "JP": "T", "CA": "TO", "SE": "ST", "DK": "CO", "FI": "HE", "NO": "OL", "AT": "VI", "AU": "AX", "IE": "IR"}


def isin_valido(isin):
    if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin):
        return False
    s = "".join(str(int(c, 36)) for c in isin[:11])
    t = 0
    for i, d in enumerate(reversed(s)):
        x = int(d)
        if i % 2 == 0:
            x *= 2
            x -= 9 if x > 9 else 0
        t += x
    return (10 - t % 10) % 10 == int(isin[11])


def sector(info):
    s, ind = (info.get("sector") or "").lower(), (info.get("industry") or "").lower()
    if "semiconductor" in ind: return "semiconductores"
    if "aerospace" in ind or "defense" in ind: return "defensa_tecnologia"
    if "waste" in ind or "water" in ind or "pollution" in ind: return "agua_residuos"
    if "personal services" in ind: return "funerarias"
    if "insurance" in ind: return "reaseguros"
    if "veterinary" in ind or "animal" in ind: return "salud_animal"
    if "farm" in ind or "agricultur" in ind: return "genetica_agro"
    return {"technology": "tecnologia", "healthcare": "salud", "financial services": "banca", "utilities": "utilities_reguladas",
            "industrials": "industria", "energy": "energia", "communication services": "telecom", "consumer cyclical": "consumo",
            "consumer defensive": "consumo", "real estate": "inmobiliario", "basic materials": "materiales"}.get(s, "general")


def num(v, factor=1.0):
    try:
        v = float(v)
        return None if v != v else round(v * factor, 4)
    except (TypeError, ValueError):
        return None


def buscar_simbolo(isin):
    res = yf.Search(isin, max_results=10).quotes or []
    acciones = [q for q in res if q.get("quoteType") in ("EQUITY", "ETF", "MUTUALFUND", None)] or res
    if not acciones:
        return None, None
    pais = isin[:2]
    suf = SUFIJO.get(pais)
    elegido = None
    # si el ISIN tiene ficha de fondo (valor liquidativo), se usa esa y no una cotización en una bolsa alemana
    fondos = [q for q in acciones if q.get("quoteType") == "MUTUALFUND"]
    if fondos and all(q.get("quoteType") in ("MUTUALFUND", "ETF") for q in acciones) and not any(q.get("quoteType") == "ETF" and not re.search(r"\.(MU|DU|BE|HM|HA|SG|F|DE)$", q["symbol"]) for q in acciones):
        f0 = fondos[0]
        # A veces Yahoo solo devuelve una pseudo-ficha «<ISIN>.SG» sin histórico (le pasó al ETF WisdomTree Quantum Computing):
        # entonces se busca el ETF por su nombre en una bolsa en euros (Xetra, Milán, París, Ámsterdam) o en Londres.
        if f0["symbol"].upper().startswith(isin) and isin[:2] in ("IE", "LU"):
            alt = etf_por_nombre(f0.get("longname") or f0.get("shortname") or "")
            if alt:
                return alt["symbol"], alt
        return f0["symbol"], f0
    if pais == "US":
        elegido = next((q for q in acciones if "." not in q["symbol"]), None)
    elif suf:
        elegido = next((q for q in acciones if q["symbol"].endswith("." + suf)), None)
    elegido = elegido or acciones[0]
    return elegido["symbol"], elegido


def etf_por_nombre(nombre):
    """Cotización del ETF con más histórico entre sus bolsas, buscando por nombre (preferencia: euros)."""
    nombre = re.sub(r"\s+(UC|UCITS.*)$", "", nombre.strip(), flags=re.I)
    if len(nombre) < 6:
        return None
    try:
        res = yf.Search(nombre + " UCITS ETF", max_results=20).quotes or []
    except Exception:
        return None
    clave = nombre.lower()[:20]
    cands = [q for q in res if q.get("quoteType") == "ETF" and clave in (q.get("longname") or q.get("shortname") or "").lower()]
    for suf in ("DE", "MI", "PA", "AS", "L", "SW"):
        for q in cands:
            if q["symbol"].endswith("." + suf):
                try:
                    if len(yf.Ticker(q["symbol"]).history(period="1mo")) > 5:
                        return q
                except Exception:
                    pass
    return None


def conservar_notas(nueva, vieja):
    """Al renovar una ficha automática se mantienen las notas añadidas en la revisión semanal (las que no son el texto fijo del bot)."""
    extra = [n for n in (vieja or {}).get("notas", []) if not n.startswith("Ficha automática")]
    if extra:
        nueva["notas"] = (nueva.get("notas") or []) + [n for n in extra if n not in (nueva.get("notas") or [])]
    # ISIN vigente cuando la acción ha cambiado de código (p. ej., tras un contrasplit): se usa para buscarla en LS Exchange
    if (vieja or {}).get("isin_actual"):
        nueva["isin_actual"] = vieja["isin_actual"]
    return nueva


INDICES = [("ibex", "ibex35"), ("s&p 500", "sp500"), ("s&p500", "sp500"), ("nasdaq", "nasdaq100"), ("stoxx 50", "eurostoxx50"),
           ("stoxx50", "eurostoxx50"), ("dax", "dax"), ("nikkei", "nikkei225"), ("hang seng", "hangseng")]


def ficha_etf(isin, sym, info, tipo="etf"):
    hoy = date.today().isoformat()
    nombre = info.get("longName") or info.get("shortName") or sym
    n = nombre.lower()
    indice = next((v for k, v in INDICES if k in n), None)
    ter = info.get("netExpenseRatio") or info.get("annualReportExpenseRatio")
    return {
        "tipo": tipo, "nombre": nombre, "ticker": sym.split(".")[0], "yahoo": sym, "bolsa": info.get("fullExchangeName") or info.get("exchange") or "",
        "tv": sym.split(".")[0], "pais": isin[:2], "divisa": info.get("currency") or "", "sector": "general", "descripcion": "",
        "indice": indice, "precio": {"v": num(info.get("regularMarketPrice") or info.get("navPrice")), "fecha": hoy, "fuente": "yf"},
        "etf": {"ter": num(ter), "patrimonio": num(info.get("totalAssets"), 1e-6), "categoria": info.get("category") or "",
                "gestora": info.get("fundFamily") or "", "rent_ytd": num(info.get("ytdReturn"), 100 if (info.get("ytdReturn") or 0) < 1 else 1)},
        "ratios": {}, "analistas": None,
        "notas": ["Ficha automática de " + ("ETF" if tipo == "etf" else "fondo") + " con datos de Yahoo Finance."],
        "fuentes": {"yf": {"nombre": "Yahoo Finance · ficha del " + ("ETF" if tipo == "etf" else "fondo") + " (automática)", "url": "https://finance.yahoo.com/quote/" + sym + "/", "fecha": hoy}},
        "automatica": True,
    }


# ---------- Tabla «Estadísticas» de la página de Yahoo (la misma que ve Víctor en la web) ----------
FILAS = {"Market Cap": "cap", "Enterprise Value": "ev", "Trailing P/E": "per_ttm", "Forward P/E": "per_fwd", "PEG Ratio (current)": "peg",
         "PEG Ratio (5yr expected)": "peg", "Price/Sales": "p_ventas", "Price/Book": "p_vc", "Enterprise Value/Revenue": "ev_ventas",
         "Enterprise Value/EBITDA": "ev_ebitda", "Profit Margin": "margen_neto", "Operating Margin (ttm)": "margen_operativo",
         "Return on Equity (ttm)": "roe", "Revenue (ttm)": "ingresos", "Gross Profit (ttm)": "bruto", "EBITDA": "ebitda",
         "Total Debt (mrq)": "deuda", "Total Debt/Equity (mrq)": "deuda_patrimonio", "Current Ratio (mrq)": "liquidez",
         "Levered Free Cash Flow (ttm)": "fcf", "Net Income Avi to Common (ttm)": "beneficio", "Diluted EPS (ttm)": "bpa", "Beta (5Y Monthly)": "beta", "52 Week Change": "var_52s",
         "Trailing Annual Dividend Yield": "rent_dividendo", "Payout Ratio": "payout"}


def valor_yahoo(t):
    t = t.strip().replace(",", "")
    if t in ("", "--", "-", "N/A"):
        return None
    m = re.fullmatch(r"(-?[\d.]+)\s*([kMBT%]?)", t)
    if not m:
        return None
    v = float(m.group(1))
    return v * {"k": 1e3, "M": 1e6, "B": 1e9, "T": 1e12}.get(m.group(2), 1)


def pagina_yahoo(sym):
    """Lee la columna «Actual» de https://finance.yahoo.com/quote/<sym>/key-statistics/ (valores idénticos a la versión en español)."""
    import html as H
    from curl_cffi import requests
    r = requests.get("https://finance.yahoo.com/quote/%s/key-statistics/" % sym, impersonate="chrome", timeout=30)
    r.raise_for_status()
    datos = {}
    for fila in re.findall(r"<tr[^>]*>(.*?)</tr>", r.text, re.S):
        celdas = [re.sub(r"\s+", " ", H.unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", fila, re.S)]
        if len(celdas) < 2:
            continue
        etiqueta = re.sub(r"\s+\d$", "", celdas[0])  # quita las notas al pie («52 Week Change 3»)
        if etiqueta in FILAS and FILAS[etiqueta] not in datos:
            datos[FILAS[etiqueta]] = valor_yahoo(celdas[1])
    return datos if datos.get("cap") or datos.get("per_ttm") else None


def ratios_desde_pagina(pg):
    """Ratios de la web a partir de la tabla «Statistics» de Yahoo (mismos valores que ve el usuario)."""
    R = {k: pg.get(k) for k in ("per_ttm", "per_fwd", "peg", "ev_ebitda", "ev_ventas", "p_ventas", "p_vc", "margen_neto", "margen_operativo",
                                 "roe", "liquidez", "beta", "var_52s", "rent_dividendo", "payout")}
    R["deuda_patrimonio"] = round(pg["deuda_patrimonio"] / 100, 4) if pg.get("deuda_patrimonio") is not None else None
    R["cap_bursatil"] = round(pg["cap"] / 1e6, 4) if pg.get("cap") else None
    R["ev"] = round(pg["ev"] / 1e6, 4) if pg.get("ev") else None
    ing, eb = pg.get("ingresos"), pg.get("ebitda")
    R["margen_bruto"] = round(pg["bruto"] / ing * 100, 3) if pg.get("bruto") and ing else None
    R["margen_ebitda"] = round(eb / ing * 100, 3) if eb and ing else None
    R["deuda_ebitda"] = round(pg["deuda"] / eb, 2) if pg.get("deuda") is not None and eb and eb > 0 else None
    R["margen_fcf"] = round(pg["fcf"] / ing * 100, 3) if pg.get("fcf") is not None and ing else None
    return R


def control_per(pg, info):
    """PER de control con las cifras de la propia tabla de Yahoo: capitalización / beneficio neto atribuible (12 meses).
    Solo si la cotización y las cuentas están en la misma moneda (si no, habría que convertir)."""
    mon = lambda m: {"GBp": "GBP", "GBX": "GBP", "ILA": "ILS", "ZAc": "ZAR"}.get(m or "", m or "")
    cap, ben = pg.get("cap"), pg.get("beneficio")
    if not cap or not ben or ben <= 0 or mon(info.get("currency")) != mon(info.get("financialCurrency") or info.get("currency")):
        return None
    return {"per": round(cap / ben, 2), "cap": cap, "beneficio": ben, "bpa": pg.get("bpa"), "moneda": mon(info.get("financialCurrency") or info.get("currency"))}


def ficha(isin, sym):
    info = yf.Ticker(sym).info or {}
    qt = (info.get("quoteType") or "").upper()
    if qt in ("ETF", "MUTUALFUND"):
        f = ficha_etf(isin, sym, info, "etf" if qt == "ETF" else "fondo")
        try:
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            from actualizar_precios import composicion
            f["composicion"] = composicion(sym)
        except Exception as ex:
            print("sin composición", ex)
        return f
    hoy = date.today().isoformat()
    deuda, ebitda = num(info.get("totalDebt")), num(info.get("ebitda"))
    rec = {"strong_buy": "Compra fuerte", "buy": "Comprar", "hold": "Mantener", "sell": "Vender", "strong_sell": "Venta fuerte",
           "underperform": "Vender", "outperform": "Comprar"}.get(info.get("recommendationKey"), None)
    precio = num(info.get("currentPrice") or info.get("regularMarketPrice"))
    objetivo = num(info.get("targetMeanPrice"))
    tv_ex = {"MC": "BME", "PA": "EURONEXT", "AS": "EURONEXT", "BR": "EURONEXT", "L": "LSE", "DE": "XETR", "MI": "MIL", "SW": "SIX"}
    p = sym.split(".")
    url = "https://finance.yahoo.com/quote/" + sym + "/key-statistics/"
    f = {
        "nombre": info.get("longName") or info.get("shortName") or sym, "ticker": p[0], "yahoo": sym,
        "bolsa": info.get("fullExchangeName") or info.get("exchange") or "", "tv": (tv_ex.get(p[1]) + ":" + p[0]) if len(p) > 1 and p[1] in tv_ex else p[0],
        "pais": info.get("country") or isin[:2], "divisa": info.get("currency") or "", "sector": sector(info),
        "industria": info.get("industry") or "", "descripcion": "",
        "precio": {"v": precio, "fecha": hoy, "fuente": "yf"},
        "ratios": {
            "cap_bursatil": num(info.get("marketCap"), 1e-6), "ev": num(info.get("enterpriseValue"), 1e-6),
            "per_ttm": num(info.get("trailingPE")), "per_fwd": num(info.get("forwardPE")), "peg": num(info.get("trailingPegRatio")),
            "ev_ebitda": num(info.get("enterpriseToEbitda")), "ev_ventas": num(info.get("enterpriseToRevenue")),
            "p_ventas": num(info.get("priceToSalesTrailing12Months")), "p_vc": num(info.get("priceToBook")),
            "deuda_ebitda": round(deuda / ebitda, 2) if deuda and ebitda and ebitda > 0 else None,
            "deuda_patrimonio": num(info.get("debtToEquity"), 0.01), "liquidez": num(info.get("currentRatio")),
            "margen_bruto": num(info.get("grossMargins"), 100), "margen_operativo": num(info.get("operatingMargins"), 100),
            "margen_ebitda": num(info.get("ebitdaMargins"), 100), "margen_neto": num(info.get("profitMargins"), 100),
            "margen_fcf": None, "roe": num(info.get("returnOnEquity"), 100), "roic": None,
            "rent_dividendo": num(info.get("trailingAnnualDividendYield"), 100), "payout": num(info.get("payoutRatio"), 100),
            "beta": num(info.get("beta")), "var_52s": num(info.get("52WeekChange"), 100),
        },
        "analistas": {"consenso": rec or "Sin dato", "n": info.get("numberOfAnalystOpinions") or 0, "objetivo": objetivo,
                      "potencial": round((objetivo / precio - 1) * 100, 2) if objetivo and precio else None, "fuente": "yf"},
        # Negociación y liquidez (mismos datos que la tabla «Share Statistics» de la página de estadísticas de Yahoo)
        "negociacion": {
            "vol_3m": num(info.get("averageVolume")), "vol_10d": num(info.get("averageVolume10days")),
            "acciones": num(info.get("sharesOutstanding")) or num(info.get("impliedSharesOutstanding")), "flotante": num(info.get("floatShares")),
            "pct_directivos": num(info.get("heldPercentInsiders"), 100), "pct_instituciones": num(info.get("heldPercentInstitutions"), 100),
            "moneda": info.get("currency") or "", "fecha": hoy,
        },
        "notas": ["Ficha automática con datos de Yahoo Finance, sin revisar todavía. En la próxima revisión la contrasto con otras fuentes y añado comentarios."],
        "fuentes": {"yf": {"nombre": "Yahoo Finance · estadísticas (ficha automática)", "url": url, "fecha": hoy}},
        "automatica": True,
    }
    try:
        pg = pagina_yahoo(sym)
    except Exception as ex:
        pg = None
        print("página Yahoo no disponible", sym, ex)
    R = f["ratios"]
    if pg:
        try:
            f["control_per"] = control_per(pg, info)
        except Exception:
            f["control_per"] = None
        # Mismos valores que la tabla «Statistics» de Yahoo; lo que no está en la tabla se calcula con sus propias cifras
        mapa = {"per_ttm": "per_ttm", "per_fwd": "per_fwd", "peg": "peg", "ev_ebitda": "ev_ebitda", "ev_ventas": "ev_ventas", "p_ventas": "p_ventas",
                "p_vc": "p_vc", "margen_neto": "margen_neto", "margen_operativo": "margen_operativo", "roe": "roe", "deuda_patrimonio": "deuda_patrimonio",
                "liquidez": "liquidez", "beta": "beta", "var_52s": "var_52s", "rent_dividendo": "rent_dividendo", "payout": "payout"}
        for k, src in mapa.items():
            R[k] = pg.get(src)
        if R.get("deuda_patrimonio") is not None:
            R["deuda_patrimonio"] = round(R["deuda_patrimonio"] / 100, 4)   # la web lo muestra como veces, Yahoo en %
        R["cap_bursatil"] = round(pg["cap"] / 1e6, 4) if pg.get("cap") else R["cap_bursatil"]
        R["ev"] = round(pg["ev"] / 1e6, 4) if pg.get("ev") else R["ev"]
        ing, eb = pg.get("ingresos"), pg.get("ebitda")
        R["margen_bruto"] = round(pg["bruto"] / ing * 100, 3) if pg.get("bruto") and ing else None
        R["margen_ebitda"] = round(eb / ing * 100, 3) if eb and ing else None
        R["deuda_ebitda"] = round(pg["deuda"] / eb, 2) if pg.get("deuda") is not None and eb and eb > 0 else None
        R["margen_fcf"] = round(pg["fcf"] / ing * 100, 3) if pg.get("fcf") is not None and ing else None
        f["calculados"] = ["margen_bruto", "margen_ebitda", "deuda_ebitda", "margen_fcf"]
        f["fuentes"]["yf"]["hora"] = datetime.now(timezone.utc).isoformat(timespec="minutes")
        f["notas"] = ["Ficha automática: los ratios son los de la tabla «Statistics» de Yahoo Finance en la fecha indicada (cambian con la cotización). "
                      "Margen bruto, margen EBITDA, margen de flujo de caja y Deuda/EBITDA los calculo con las cifras de esa misma tabla."]
    return f


def main():
    # varios ISIN separados por comas en el lanzamiento manual: se procesan uno a uno
    manual = [x.strip().upper() for x in os.environ.get("ISIN_MANUAL", "").split(",") if x.strip()]
    if not os.environ.get("TITULO") and len(manual) > 1:
        resultados = []
        for i in manual:
            os.environ["ISIN_MANUAL"] = i
            main()
            resultados.append(open(os.path.join(RAIZ, "resultado.txt")).read())
        open(os.path.join(RAIZ, "resultado.txt"), "w").write("\n".join(resultados))
        return
    titulo = os.environ.get("TITULO", "") or ("Añadir: " + os.environ.get("ISIN_MANUAL", ""))
    m = re.search(r"\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b", titulo.upper())
    res = os.path.join(RAIZ, "resultado.txt")
    if not m or not isin_valido(m.group(1)):
        open(res, "w").write("No he encontrado un ISIN válido en el título de la petición.")
        return
    isin = m.group(1)
    base = json.load(open(os.path.join(DATOS, "empresas.json"), encoding="utf-8"))["empresas"]
    ruta_auto = os.path.join(DATOS, "empresas_auto.json")
    auto = json.load(open(ruta_auto, encoding="utf-8"))
    if isin in base and not titulo.lower().startswith("actualizar"):
        open(res, "w").write(f"{isin} ya está en la base revisada: {base[isin]['nombre']}.")
        return
    sym, _ = buscar_simbolo(isin)
    if not sym:
        open(res, "w").write(f"Yahoo Finance no encuentra el ISIN {isin}. Lo reviso a mano en la próxima actualización.")
        sys.exit(0)
    f = ficha(isin, sym)
    if isin in base:  # petición de actualizar una ficha revisada: solo se refrescan precio y ratios no revisados
        open(res, "w").write(f"{isin} es una ficha revisada; la actualizo en la próxima revisión manual.")
        return
    auto["empresas"][isin] = conservar_notas(f, auto["empresas"].get(isin))
    json.dump(auto, open(ruta_auto, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(res, "w").write(f"Ficha automática creada para {f['nombre']} ({sym}). En unos minutos estará en la web con su gráfico.")


if __name__ == "__main__":
    main()
