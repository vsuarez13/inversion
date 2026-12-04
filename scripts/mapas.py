"""Mapa de calor de los índices de la portada: empresas de cada índice con su variación del día, capitalización, sector e ISIN.

Fuente: el escáner de TradingView (el mismo servicio que usa su mapa de calor en tradingview.com). Se guarda en data/mapas.json
y se publica en la rama «vivo» con los precios. Si un índice falla, se conservan sus datos anteriores (con su hora) para no
dejar el mapa vacío; la web avisa cuando están viejos.
"""
import json, os, sys, urllib.request
from datetime import datetime, timezone

INDICES = {   # id de la portada -> lista de constituyentes de TradingView
    "sp500": "SYML:SP;SPX", "nasdaq100": "SYML:NASDAQ;NDX", "eurostoxx50": "SYML:TVC;SX5E", "ibex35": "SYML:BME;IBC",
    "dax": "SYML:XETR;DAX", "nikkei225": "SYML:TVC;NI225", "hangseng": "SYML:HSI;HSI",
}
COLS = ["name", "description", "change", "market_cap_basic", "sector", "isin", "update_mode", "close", "currency", "logoid"]
SECTORES = {
    "Electronic Technology": "Tecnología electrónica", "Technology Services": "Servicios tecnológicos", "Finance": "Finanzas",
    "Retail Trade": "Comercio minorista", "Health Technology": "Tecnologías sanitarias", "Consumer Non-Durables": "Consumo no duradero",
    "Producer Manufacturing": "Fabricación industrial", "Energy Minerals": "Minerales energéticos", "Consumer Services": "Servicios al consumidor",
    "Utilities": "Servicios públicos", "Transportation": "Transporte", "Consumer Durables": "Bienes de consumo duraderos",
    "Commercial Services": "Servicios comerciales", "Process Industries": "Industrias de proceso", "Communications": "Comunicaciones",
    "Industrial Services": "Servicios industriales", "Health Services": "Servicios sanitarios", "Non-Energy Minerals": "Minerales no energéticos",
    "Distribution Services": "Distribución", "Miscellaneous": "Otros", "Government": "Gobierno",
}
RUTA = "data/mapas.json"


def pedir(lista):
    cuerpo = json.dumps({"columns": COLS, "symbols": {"symbolset": [lista]}, "sort": {"sortBy": "market_cap_basic", "sortOrder": "desc"}, "range": [0, 700]}).encode()
    r = urllib.request.Request("https://scanner.tradingview.com/global/scan", data=cuerpo, method="POST",
                               headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (uso personal)"})
    d = json.loads(urllib.request.urlopen(r, timeout=30).read().decode())
    filas, modos = [], {}
    for x in d.get("data", []):
        v = dict(zip(COLS, x["d"]))
        if v["change"] is None or not v["market_cap_basic"]:
            continue
        modos[v["update_mode"] or ""] = modos.get(v["update_mode"] or "", 0) + 1
        # [ticker, nombre, variación %, capitalización (USD), sector, ISIN, símbolo TradingView, logo de TradingView]
        filas.append([v["name"], v["description"], round(v["change"], 2), round(v["market_cap_basic"]), SECTORES.get(v["sector"], v["sector"] or "Otros"), v["isin"] or "", x["s"], v["logoid"] or ""])
    modo = max(modos, key=modos.get) if modos else ""
    retraso = int(modo.rsplit("_", 1)[1]) // 60 if modo.startswith("delayed") and modo.rsplit("_", 1)[1].isdigit() else 0
    return filas, retraso


def main():
    try:
        viejo = json.load(open(RUTA))
    except Exception:
        viejo = {"indices": {}}
    ahora = datetime.now(timezone.utc).isoformat(timespec="minutes")
    out = {"actualizado": ahora, "fuente": {"nombre": "TradingView (escáner de su mapa de calor)", "url": "https://www.tradingview.com/heatmap/stock/"}, "indices": {}}
    for id_, lista in INDICES.items():
        try:
            filas, retraso = pedir(lista)
            if len(filas) < 20:
                raise ValueError("solo %d empresas" % len(filas))
            out["indices"][id_] = {"hora": ahora, "retraso_min": retraso, "empresas": filas}
            print(id_, len(filas), "empresas, retraso", retraso, "min")
        except Exception as ex:
            print("sin datos nuevos de", id_, ex, file=sys.stderr)
            if id_ in viejo.get("indices", {}):
                out["indices"][id_] = viejo["indices"][id_]
    json.dump(out, open(RUTA, "w"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
