"""Mi cartera.
  python scripts/cartera.py aplicar             -> lee la petición (issue «Cartera: …») y guarda data/cartera.json; da de alta en la base los activos nuevos
  python scripts/cartera.py calcular [precios]  -> expande aportaciones periódicas y calcula el histórico diario -> data/cartera_calc.json
El histórico se recalcula siempre a partir de los movimientos y de los precios de cierre: no se acumula nada día a día."""
import json, os, re, sys
from datetime import date, datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.path.join(RAIZ, "data")
TIPOS = {"accion", "etf", "fondo", "rf", "liquidez", "efectivo"}
MANUALES = ("rf", "liquidez", "efectivo")   # valor puesto a mano, sin cotización
ISIN = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")


def leer(ruta, defecto):
    try:
        return json.load(open(ruta, encoding="utf-8"))
    except Exception:
        return defecto


def num(v, minimo=None):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f != f or (minimo is not None and f < minimo):
        return None
    return f


def fecha_ok(t):
    try:
        return date.fromisoformat(str(t)[:10]).isoformat()
    except Exception:
        return None


def validar(c):
    """Deja solo campos conocidos y valores válidos (lo que llega de la petición es texto libre)."""
    out = {"version": 1, "actualizado": datetime.now(timezone.utc).isoformat(timespec="minutes"), "posiciones": [],
           "ajustes": {"historial_desde": fecha_ok((c.get("ajustes") or {}).get("historial_desde"))}}
    apo = (c.get("ajustes") or {}).get("aportado") or {}
    if isinstance(apo, dict):   # «Invertido» que da cada plataforma (aportado neto), para la ganancia real
        apo = {str(k)[:40]: round(num(v, 0), 2) for k, v in list(apo.items())[:10] if num(v, 0) is not None}
        if apo:
            out["ajustes"]["aportado"] = apo
    for i, p in enumerate((c.get("posiciones") or [])[:200]):
        tipo = p.get("tipo") if p.get("tipo") in TIPOS else "accion"
        isin = str(p.get("isin") or "").upper().strip()
        q = {"id": re.sub(r"[^a-zA-Z0-9_-]", "", str(p.get("id") or "p%d" % i))[:20] or "p%d" % i, "tipo": tipo,
             "nombre": str(p.get("nombre") or isin or "Activo")[:120]}
        if isin and ISIN.match(isin):
            q["isin"] = isin
        if p.get("broker"):
            q["broker"] = str(p["broker"])[:40]
        movs = []
        for m in (p.get("movimientos") or [])[:2000]:
            f, n, pr, imp = fecha_ok(m.get("fecha")), num(m.get("participaciones"), 0), num(m.get("precio"), 0), num(m.get("importe"), 0)
            tipo_m = "venta" if m.get("tipo") == "venta" else "compra"
            if f and n:
                movs.append({"fecha": f, "participaciones": n, "precio": pr, "tipo": tipo_m})
            elif f and imp:   # solo importe: las participaciones se calculan con el precio de ese día
                movs.append({"fecha": f, "importe": imp, "tipo": tipo_m})
        q["movimientos"] = sorted(movs, key=lambda m: m["fecha"])
        per = []
        for r in (p.get("periodicas") or [])[:10]:
            imp, dia, desde = num(r.get("importe"), 0), int(num(r.get("dia"), 1) or 1), fecha_ok(r.get("desde"))
            if imp and desde:
                per.append({"importe": imp, "dia": min(28, max(1, dia)), "desde": desde, "hasta": fecha_ok(r.get("hasta"))})
        if per:
            q["periodicas"] = per
        if tipo in MANUALES or p.get("manual"):
            m = p.get("manual") or {}
            v, tae, desde = num(m.get("valor"), 0), num(m.get("tae")) or 0.0, fecha_ok(m.get("desde")) or date.today().isoformat()
            if tipo == "efectivo":
                tae = 0.0   # el efectivo no rinde
            if v is not None:
                q["manual"] = {"valor": v, "tae": tae, "desde": desde, "vencimiento": fecha_ok(m.get("vencimiento"))}
        if tipo not in MANUALES and not q.get("isin"):
            continue   # sin ISIN no hay cotización: solo se admite como renta fija o liquidez (valor manual)
        out["posiciones"].append(q)
    return out


def aplicar():
    cuerpo = os.environ.get("CUERPO", "")
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cuerpo, re.S) or re.search(r"(\{.*\})", cuerpo, re.S)
    res = os.path.join(RAIZ, "resultado.txt")
    if not m:
        open(res, "w").write("No he encontrado los datos de la cartera en la petición.")
        return
    try:
        c = validar(json.loads(m.group(1)))
    except Exception as ex:
        open(res, "w").write("Los datos de la cartera no son válidos: %s" % ex)
        return
    json.dump(c, open(os.path.join(DATOS, "cartera.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    # activos nuevos (con ISIN y precio de mercado): se dan de alta en la base para tener su cotización
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import anadir_empresa as ae
    base = leer(os.path.join(DATOS, "empresas.json"), {"empresas": {}})["empresas"]
    ruta_auto = os.path.join(DATOS, "empresas_auto.json")
    auto = leer(ruta_auto, {"empresas": {}})
    nuevos = []
    for p in c["posiciones"]:
        i = p.get("isin")
        if not i or p["tipo"] in MANUALES or i in base or i in auto["empresas"]:
            continue
        try:
            sym, _ = ae.buscar_simbolo(i)
            if sym:
                auto["empresas"][i] = ae.ficha(i, sym)
                nuevos.append(i)
        except Exception as ex:
            print("alta ERROR", i, ex, file=sys.stderr)
    if nuevos:
        json.dump(auto, open(ruta_auto, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    # posiciones añadidas solo con el ISIN: se les pone el nombre real de su ficha
    cambio = False
    for p in c["posiciones"]:
        e = base.get(p.get("isin")) or auto["empresas"].get(p.get("isin"))
        if e and (not p.get("nombre") or p["nombre"] == p.get("isin")):
            p["nombre"] = e["nombre"]; cambio = True
    if cambio:
        json.dump(c, open(os.path.join(DATOS, "cartera.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(res, "w").write("Cartera guardada: %d posiciones%s." % (len(c["posiciones"]), (", %d activos nuevos dados de alta" % len(nuevos)) if nuevos else ""))
    print(open(res).read())
    return nuevos


def serie_eur(dir_precios, isin):
    d = leer(os.path.join(dir_precios, isin + ".json"), None)
    if not d or not d.get("diario"):
        return None
    out = {}
    for t, v in d["diario"]:
        # la vela diaria lleva la hora de inicio del día de su bolsa; +12 h cae siempre dentro de ese día
        out[datetime.fromtimestamp(t + 12 * 3600, timezone.utc).date().isoformat()] = v
    return out


def precio_en(serie, dia):
    """Último cierre disponible hasta ese día (fines de semana y festivos toman el anterior)."""
    claves = [k for k in serie if k <= dia]
    return serie[max(claves)] if claves else None


def expandir(p, serie):
    """Aportaciones periódicas -> movimientos (participaciones = importe / precio de ese día)."""
    movs, sin = [], []
    for m in p.get("movimientos", []):
        if m.get("participaciones"):
            movs.append(dict(m, origen="manual"))
        elif m.get("importe") and serie:
            dias = sorted(k for k in serie if k >= m["fecha"])
            if dias and (date.fromisoformat(dias[0]) - date.fromisoformat(m["fecha"])).days <= 7:
                pr = serie[dias[0]]
                movs.append({"fecha": dias[0], "participaciones": round(m["importe"] / pr, 6), "precio": pr, "tipo": m["tipo"], "origen": "importe"})
            else:
                sin.append(m["fecha"])
        elif m.get("importe"):
            sin.append(m["fecha"])
    hoy = date.today()
    for r in p.get("periodicas", []):
        d0 = date.fromisoformat(r["desde"])
        fin = date.fromisoformat(r["hasta"]) if r.get("hasta") else hoy
        y, mth = d0.year, d0.month
        while True:
            f = date(y, mth, r["dia"])
            if f > fin:
                break
            if f >= d0 and not serie:
                sin.append(f.isoformat())
            elif f >= d0:
                dias = sorted(k for k in serie if k >= f.isoformat())   # si ese día no cotiza, el siguiente con precio (máx. 7 días)
                if not dias or (date.fromisoformat(dias[0]) - f).days > 7:
                    sin.append(f.isoformat())
                elif date.fromisoformat(dias[0]) <= fin:
                    pr = serie[dias[0]]
                    movs.append({"fecha": dias[0], "participaciones": round(r["importe"] / pr, 6), "precio": pr, "tipo": "compra", "origen": "periodica"})
            mth += 1
            if mth == 13:
                y, mth = y + 1, 1
    return sorted(movs, key=lambda m: m["fecha"]), sin


def calcular(dir_precios):
    c = leer(os.path.join(DATOS, "cartera.json"), None)
    if not c or not c.get("posiciones"):
        json.dump({"actualizado": datetime.now(timezone.utc).isoformat(timespec="minutes"), "posiciones": [], "historial": []},
                  open(os.path.join(DATOS, "cartera_calc.json"), "w", encoding="utf-8"))
        return
    hoy = date.today().isoformat()
    pos_out, series, flujos, primeras = [], {}, {}, []
    for p in c["posiciones"]:
        s = serie_eur(dir_precios, p["isin"]) if p.get("isin") and p["tipo"] not in MANUALES else None
        movs, sin = expandir(p, s)
        n = coste = 0.0
        for m in movs:
            signo = -1 if m["tipo"] == "venta" else 1
            if signo > 0:
                coste += m["participaciones"] * (m["precio"] or 0)
            elif n:
                coste -= coste * min(1, m["participaciones"] / n)   # una venta reduce el coste en proporción
            n += signo * m["participaciones"]
            flujos[m["fecha"]] = flujos.get(m["fecha"], 0) + signo * m["participaciones"] * (m["precio"] or (precio_en(s, m["fecha"]) if s else 0) or 0)
        q = {"id": p["id"], "isin": p.get("isin"), "nombre": p["nombre"], "tipo": p["tipo"], "participaciones": round(n, 6),
             "coste": round(coste, 2), "precio_medio": round(coste / n, 4) if n else None, "n_movimientos": len(movs),
             "n_periodicas": sum(1 for m in movs if m.get("origen") == "periodica"), "periodicas_sin_precio": sin[:60], "sin_precio": bool(p.get("isin") and p["tipo"] not in MANUALES and not s)}
        if p.get("manual"):
            q["manual"] = p["manual"]
            flujos[p["manual"]["desde"]] = flujos.get(p["manual"]["desde"], 0) + p["manual"]["valor"]
            primeras.append(p["manual"]["desde"])
        if movs:
            primeras.append(movs[0]["fecha"])
        pos_out.append(q)
        series[p["id"]] = (p, s, movs)
    historial = []
    if primeras:
        d = date.fromisoformat(min(primeras))
        prev_v = None
        while d.isoformat() <= hoy:
            dia = d.isoformat()
            if d.weekday() < 5:
                v = 0.0
                for pid, (p, s, movs) in series.items():
                    if p.get("manual"):
                        m = p["manual"]
                        if dia >= m["desde"]:
                            fin = min(dia, m.get("vencimiento") or dia)
                            v += m["valor"] * (1 + (m["tae"] or 0) / 100) ** ((date.fromisoformat(fin) - date.fromisoformat(m["desde"])).days / 365)
                        continue
                    n = sum((-1 if x["tipo"] == "venta" else 1) * x["participaciones"] for x in movs if x["fecha"] <= dia)
                    if n and s:
                        pr = precio_en(s, dia)
                        if pr:
                            v += n * pr
                f = flujos.get(dia, 0)
                var = ((v - f) / prev_v - 1) * 100 if prev_v else None   # rentabilidad del día sin contar aportaciones
                historial.append([dia, round(v, 2), round(f, 2), round(var, 3) if var is not None else None])
                prev_v = v if v else prev_v
            d += timedelta(days=1)
    json.dump({"actualizado": datetime.now(timezone.utc).isoformat(timespec="minutes"), "posiciones": pos_out, "historial": historial},
              open(os.path.join(DATOS, "cartera_calc.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("cartera:", len(pos_out), "posiciones,", len(historial), "días de histórico")


if __name__ == "__main__":
    modo = sys.argv[1] if len(sys.argv) > 1 else "calcular"
    if modo == "aplicar":
        aplicar()
    else:
        calcular(sys.argv[2] if len(sys.argv) > 2 else os.path.join(DATOS, "precios"))
