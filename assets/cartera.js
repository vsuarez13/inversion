/* Mi cartera: posiciones en tiempo real, histórico diario y editor.
   Los datos se guardan en data/cartera.json (público, por decisión de Víctor) a través de una petición «Cartera: …» que aplica el bot.
   Precios: rama «vivo» (cada 5 min); para acciones y ETF se usa LS Exchange (tiempo real, la de Trade Republic) si es más reciente. */
(function () {
  "use strict";
  const $ = (s, el) => (el || document).querySelector(s);
  const A = () => window.APP;
  const esc = (s) => A().esc(s), nf = (v, d) => A().nf(v, d);
  const LS_BORR = "carteraBorrador", LS_HIST = "carteraHistDesde", LS_PEST = "pestCartera", LS_RANGO = "carteraRango";
  const TIPO = { accion: "Acción", etf: "ETF", fondo: "Fondo", rf: "Renta fija", liquidez: "Liquidez", efectivo: "Efectivo en la cartera" };
  const MANUAL = (t) => t === "rf" || t === "liquidez" || t === "efectivo";
  const PAISES = { "united states": "us", spain: "es", france: "fr", germany: "de", "united kingdom": "gb", italy: "it", netherlands: "nl", switzerland: "ch", japan: "jp", china: "cn",
    "hong kong": "hk", ireland: "ie", luxembourg: "lu", canada: "ca", australia: "au", sweden: "se", denmark: "dk", norway: "no", finland: "fi", belgium: "be", portugal: "pt", austria: "at",
    "south korea": "kr", taiwan: "tw", india: "in", brazil: "br", mexico: "mx" };
  const BROKERS = ["MyInvestor", "MyInvestor · Cartera Metal", "Trade Republic"];
  const SIN_BROKER = "Sin plataforma";
  let C = null, CALC = null, temporizador = null, grafHist = null;

  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const eur = (v, d = 2) => (v == null || isNaN(v) ? "—" : nf(v, d) + " €");
  const pct = (v, d = 2) => (v == null || isNaN(v) ? "—" : (v >= 0 ? "+" : "−") + nf(Math.abs(v), d) + " %");
  const signoCls = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");
  const repo = () => (window.CONFIG && CONFIG.repo) || "";

  function bandera(p) {
    const e = (A().DB && A().DB.empresas[p.isin]) || {};
    let cc = PAISES[String(e.pais || "").toLowerCase()] || (String(e.pais || "").length === 2 ? e.pais.toLowerCase() : null);
    if (!cc && p.isin) cc = p.isin.slice(0, 2).toLowerCase();
    if (MANUAL(p.tipo)) return '<span class="bandera glob" title="' + esc(TIPO[p.tipo]) + '">' + (p.tipo === "rf" ? "🏦" : p.tipo === "efectivo" ? "🪙" : "💶") + "</span>";
    if (!cc || cc === "xs" || cc === "eu") return '<span class="bandera glob" title="Internacional">🌐</span>';
    return '<img class="bandera" src="https://flagcdn.com/20x15/' + esc(cc) + '.png" width="20" height="15" alt="' + esc(cc.toUpperCase()) + '" title="País: ' + esc(cc.toUpperCase()) + '" loading="lazy">';
  }
  function bolsaDe(p, e) {
    const c = (p.isin || "").slice(0, 2), b = String((e && e.bolsa) || "").toLowerCase();
    if (/nasdaq|nyse|new york/.test(b) || c === "US") return "us";
    if (/tokyo|japan/.test(b) || c === "JP") return "jp";
    if (/hong kong/.test(b) || c === "HK") return "hk";
    return "eu";
  }

  async function cargar(fresco) {
    const [c, k] = await Promise.all([
      window.datosVivo("data/cartera.json").catch(() => fetch("data/cartera.json", { cache: "no-store" }).then((r) => r.json())).catch(() => ({ posiciones: [] })),
      window.datosVivo("data/cartera_calc.json").catch(() => fetch("data/cartera_calc.json", { cache: "no-store" }).then((r) => r.json())).catch(() => ({ posiciones: [], historial: [] }))
    ]);
    C = c; CALC = k;
  }

  /* ---------- Plataformas: logo y desplegables ---------- */
  const LOGOS = [["myinvestor", "myinvestor.es"], ["trade republic", "traderepublic.com"], ["degiro", "degiro.es"], ["interactive", "interactivebrokers.com"], ["indexa", "indexacapital.com"], ["renta 4", "r4.com"], ["openbank", "openbank.es"]];
  const LS_ABIERTOS = "carteraGruposAbiertos";
  const abiertos = ls.get(LS_ABIERTOS, {}) || {};
  function logoBroker(g) {
    const d = (LOGOS.find(([k]) => g.toLowerCase().includes(k)) || [])[1], ini = esc((g.match(/\b\w/g) || ["?"]).slice(0, 2).join("").toUpperCase());
    return '<span class="cg-logo">' + (d ? '<img src="https://www.google.com/s2/favicons?domain=' + d + '&sz=64" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode(\'' + ini + '\'))">' : ini) + "</span>";
  }

  /* ---------- Precio actual de cada posición ---------- */
  async function cotizacion(p) {
    if (MANUAL(p.tipo)) {
      const m = p.manual || {}; if (m.valor == null) return null;
      if (p.tipo === "efectivo") return { manual: true, valor: m.valor, cambio: 0, estado: "manual", texto: "Efectivo sin invertir" + (m.desde ? " · saldo a " + A().fechaES(m.desde) : "") };
      const hoy = new Date(), desde = new Date(m.desde + "T12:00:00"), fin = m.vencimiento && new Date(m.vencimiento + "T12:00:00") < hoy ? new Date(m.vencimiento + "T12:00:00") : hoy;
      const v = m.valor * Math.pow(1 + (m.tae || 0) / 100, Math.max(0, (fin - desde) / 864e5) / 365);
      const ayer = m.valor * Math.pow(1 + (m.tae || 0) / 100, Math.max(0, (fin - desde) / 864e5 - 1) / 365);
      return { manual: true, valor: v, cambio: v - ayer, estado: "manual", texto: (m.tae ? nf(m.tae, 2) + " % TAE" : "Sin interés") + (m.vencimiento ? " · vence el " + A().fechaES(m.vencimiento) : "") };
    }
    if (!p.isin) return null;
    const [y, l] = await Promise.all([window.datosVivo("data/precios/" + p.isin + ".json").catch(() => null), p.tipo === "fondo" ? null : window.datosVivo("data/precios/" + p.isin + "_ls.json").catch(() => null)]);
    if (!y && !l) return null;
    const e = A().DB && A().DB.empresas[p.isin];
    const usarLS = l && l.ultimo && (!y || (l.ultima_hora || 0) >= (y.ultima_hora || 0) - 60);
    const d = usarLS ? l : y, bolsa = usarLS ? (l.bolsa || "ls") : bolsaDe(p, e);
    const esFondo = p.tipo === "fondo" || (y && y.control && y.control.fondo);
    const abierto = !esFondo && window.mercadoAbierto(bolsa, false);
    const edad = Date.now() / 1000 - (d.ultima_hora || 0);
    const hora = new Date((d.ultima_hora || 0) * 1000);
    const horaTxt = hora.toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    let estado, texto;
    if (esFondo) { estado = "fondo"; texto = "Valor liquidativo del " + hora.toLocaleDateString("es-ES", { day: "numeric", month: "short" }) + " (los fondos dan un precio al día)"; }
    else if (abierto && edad > 20 * 60) { estado = "retraso"; texto = "Mercado abierto, pero el último precio es de hace " + Math.round(edad / 60) + " min (" + horaTxt + ")"; }
    else if (abierto) { estado = "abierto"; texto = "En mercado · " + (usarLS ? (l.fuente || "LS Exchange") : "su bolsa") + " · " + hora.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) + (edad >= 60 ? " (hace " + Math.round(edad / 60) + " min)" : " (ahora)"); }
    else { estado = "cerrado"; texto = "Cerrado · último precio: " + horaTxt; }
    return { precio: d.ultimo, previo: d.cierre_anterior, fuente: usarLS ? (l.fuente || "LS Exchange") : esFondo ? "Valor liquidativo" : "Yahoo Finance", estado, texto, hora: d.ultima_hora };
  }

  /* ---------- Pestaña «Mi cartera» ---------- */
  async function pintarPosiciones() {
    const cont = $("#cart-pos"); if (!cont) return;
    const calc = {}; (CALC.posiciones || []).forEach((q) => (calc[q.id] = q));
    const pos = C.posiciones || [];
    if (!pos.length) { cont.innerHTML = '<div class="cart-vacia"><p>Todavía no has añadido nada a tu cartera.</p><button class="btn" data-ir="editar">Añadir mis activos</button></div>'; return; }
    const filas = await Promise.all(pos.map(async (p) => ({ p, q: calc[p.id], c: await cotizacion(p) })));
    let total = 0, cambio = 0, coste = 0, conCoste = 0, efectivo = 0;
    filas.forEach((f) => {
      if (!f.c) return;
      if (f.c.manual) { f.valor = f.c.valor; f.cambioE = f.c.cambio; f.coste = f.p.tipo === "efectivo" ? null : (f.p.manual || {}).valor; if (f.p.tipo === "efectivo") efectivo += f.valor || 0; }
      else if (f.q && f.q.participaciones) {
        f.valor = f.q.participaciones * f.c.precio;
        f.cambioE = f.c.previo ? f.q.participaciones * (f.c.precio - f.c.previo) : 0;
        f.coste = f.q.coste;
      }
      if (f.valor != null) { total += f.valor; cambio += f.cambioE || 0; if (f.coste) { coste += f.coste; conCoste += f.valor; } }
    });
    // Si la plataforma da su «Invertido» (aportado neto), la ganancia de sus activos se mide contra él, como en MyInvestor
    const APO = (C.ajustes && C.ajustes.aportado) || {};
    const gruposApo = {};
    filas.forEach((f) => { const g = f.p.broker || SIN_BROKER; if (APO[g] == null || f.p.tipo === "efectivo" || f.valor == null) return; (gruposApo[g] = gruposApo[g] || { v: 0, c: 0, vSin: 0 }); gruposApo[g].v += f.valor; gruposApo[g].c += f.coste || 0; if (!f.coste) gruposApo[g].vSin += f.valor; });
    Object.entries(gruposApo).forEach(([g, x]) => { coste += APO[g] - x.c; conCoste += x.vSin; x.apo = APO[g]; x.gan = x.v - APO[g]; });
    const cambioPct = total - cambio ? (cambio / (total - cambio)) * 100 : null, gan = conCoste - coste, ganPct = coste ? (gan / coste) * 100 : null;
    const horas = filas.map((f) => f.c && f.c.hora).filter(Boolean), ultima = horas.length ? new Date(Math.max(...horas) * 1000) : null;
    let h = '<div class="cart-resumen">' +
      '<div class="kpi grande"><div class="k">Valor de la cartera</div><div class="v">' + eur(total) + "</div>" + (efectivo ? '<div class="s">' + eur(total - efectivo) + " en activos + " + eur(efectivo) + " de efectivo</div>" : "") + "</div>" +
      '<div class="kpi"><div class="k">Hoy</div><div class="v ' + signoCls(cambio) + '">' + (cambio >= 0 ? "+" : "−") + eur(Math.abs(cambio)) + '</div><div class="s ' + signoCls(cambioPct) + '">' + pct(cambioPct) + "</div></div>" +
      '<div class="kpi"><div class="k">Ganancia total</div><div class="v ' + signoCls(gan) + '">' + (coste ? (gan >= 0 ? "+" : "−") + eur(Math.abs(gan)) : "—") + '</div><div class="s ' + signoCls(ganPct) + '">' + (coste ? pct(ganPct) : "") + "</div></div>" +
      '<div class="kpi"><div class="k">Invertido</div><div class="v">' + (coste ? eur(coste) : "—") + "</div></div></div>";
    const soloFondos = filas.every((f) => !f.c || f.c.manual || f.c.estado === "fondo");
    h += '<p class="meta cart-hora">' + (ultima ? (soloFondos ? "Valor liquidativo del " + esc(ultima.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short" })) + " (los fondos publican un precio al día, normalmente a la mañana siguiente). «Hoy» es la variación de ese último valor. " : "Precios hasta las " + esc(ultima.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })) + " del " + esc(ultima.toLocaleDateString("es-ES", { day: "numeric", month: "short" })) + ". ") : "") + (efectivo ? "La ganancia y lo invertido no cuentan el efectivo sin invertir. " : "") + (Object.keys(gruposApo).length ? "Ganancia total = valor − lo aportado según tu plataforma (" + Object.keys(gruposApo).map(esc).join(", ") + "); la de cada fondo cuenta desde su entrada en él (traspasos y rebalanceos rehacen su coste). " : "") +
      "Se renuevan cada 5 minutos de 7:00 a 23:00 (lunes a viernes) y esta página se refresca sola cada minuto. Acciones y ETF: precio de LS Exchange (tiempo real) cuando lo hay; si no, el de su bolsa (Yahoo, hasta 15 min de retraso).</p>";
    const grupos = {};
    filas.forEach((f) => { const g = f.p.broker || SIN_BROKER; (grupos[g] = grupos[g] || []).push(f); });
    const ordenG = Object.keys(grupos).sort((a, b) => grupos[b].reduce((x, f) => x + (f.valor || 0), 0) - grupos[a].reduce((x, f) => x + (f.valor || 0), 0));
    const varias = ordenG.length > 1 || ordenG[0] !== SIN_BROKER;
    h += ordenG.map((g) => {
      const fs = grupos[g], vt = fs.reduce((x, f) => x + (f.valor || 0), 0), ct = fs.reduce((x, f) => x + (f.cambioE || 0), 0), cp = vt - ct ? (ct / (vt - ct)) * 100 : null;
      let gg = null, gb = null;   // ganancia del grupo y su base
      if (gruposApo[g]) { gg = gruposApo[g].gan; gb = gruposApo[g].apo; }
      else { const cc = fs.filter((f) => f.coste && f.valor != null); if (cc.length) { gb = cc.reduce((x, f) => x + f.coste, 0); gg = cc.reduce((x, f) => x + f.valor, 0) - gb; } }
      if (!varias) return '<div class="cart-lista">' + fila(fs) + "</div>";
      const nAct = fs.filter((f) => f.p.tipo !== "efectivo").length, hayEf = fs.some((f) => f.p.tipo === "efectivo");
      const enMercado = fs.some((f) => f.c && f.c.estado === "abierto");
      const abiertoG = !!abiertos[g], n2 = (x) => (x >= 0 ? "+" : "−") + eur(Math.abs(x));
      return '<div class="cart-bloque' + (abiertoG ? " abierto" : "") + '"><button class="cart-grupo" data-grupo="' + esc(g) + '" aria-expanded="' + abiertoG + '">' + logoBroker(g) +
        '<span class="cg-nom"><b>' + esc(g) + (enMercado ? ' <span class="cg-vivo" title="Hay activos cotizando ahora"><i></i>En mercado</span>' : "") + '</b><span class="cg-sub">' + nAct + " " + (nAct === 1 ? "activo" : "activos") + (hayEf ? " + efectivo" : "") + (total ? " · " + nf((vt / total) * 100, 1) + " % del total" : "") + "</span></span>" +
        '<span class="cg-datos"><span class="cg-dato"><span class="k">Valor</span><b>' + eur(vt) + "</b></span>" +
        '<span class="cg-dato"><span class="k">Hoy</span><b class="' + signoCls(ct) + '">' + pct(cp) + '</b><span class="' + signoCls(ct) + '">' + n2(ct) + "</span></span>" +
        '<span class="cg-dato"><span class="k">Ganancia total</span>' + (gg != null ? '<b class="' + signoCls(gg) + '">' + n2(gg) + '</b><span class="' + signoCls(gg) + '">' + pct((gg / gb) * 100) + "</span>" : "<b>—</b>") + "</span></span>" +
        '<span class="cg-flecha" aria-hidden="true">▾</span></button>' +
        '<div class="cart-lista"' + (abiertoG ? "" : " hidden") + ">" + fila(fs) + (gruposApo[g] ? '<p class="meta">Ganancia total sobre ' + eur(gruposApo[g].apo) + " aportados (dato de la plataforma); la de cada fondo cuenta desde su entrada en él.</p>" : "") + "</div></div>";
    }).join("");
    function fila(fs) { return fs.sort((a, b) => (b.valor || 0) - (a.valor || 0)).map((f) => {
      const p = f.p, c = f.c, q = f.q, peso = total && f.valor ? (f.valor / total) * 100 : null;
      const varDia = c && !c.manual && c.previo ? (c.precio / c.previo - 1) * 100 : c && c.manual && f.valor ? (f.cambioE / (f.valor - f.cambioE)) * 100 : null;
      const ganP = f.coste && f.valor != null ? f.valor - f.coste : null;
      const apagado = c && (c.estado === "cerrado" || c.estado === "fondo") ? " apagado" : "";
      const enlace = p.isin && A().DB && A().DB.empresas[p.isin] ? '<a href="#/empresa/' + esc(p.isin) + '">' + esc(p.nombre) + "</a>" : esc(p.nombre);
      const pendiente = !c ? (q && q.sin_precio ? "Dando de alta su cotización: en unos minutos aparecerá su precio." : "Sin cotización todavía (se calcula en la próxima actualización).") : "";
      const avisoDCA = q && q.periodicas_sin_precio && q.periodicas_sin_precio.length ? '<div class="cart-aviso">⚠ ' + q.periodicas_sin_precio.length + " aportaciones sin precio disponible en su fecha (" + esc(A().fechaES(q.periodicas_sin_precio[0])) + "…) no se han podido calcular. Añádelas en «Editar» con sus participaciones.</div>" : "";
      return '<div class="cart-fila' + apagado + (c && c.estado === "retraso" ? " retraso" : "") + '">' +
        '<div class="cf-nom">' + bandera(p) + '<div><div class="cf-t">' + enlace + ' <span class="tipo-b">' + esc(TIPO[p.tipo] || p.tipo) + '</span><span class="cf-q"><button class="cf-quitar" data-quitar="' + esc(p.id) + '" title="Quitar de la cartera">✕ Quitar</button></span></div>' +
        '<div class="cf-s">' + (p.isin ? esc(p.isin) : "") + (q && q.participaciones ? " · " + nf(q.participaciones, q.participaciones % 1 ? 3 : 0) + " part." + (q.precio_medio ? " a " + eur(q.precio_medio) + " de media" : "") : "") + "</div>" +
        '<div class="cf-est est-' + esc(c ? c.estado : "pend") + '"><i></i>' + esc(c ? c.texto : pendiente) + "</div></div></div>" +
        '<div class="cf-num"><div class="cf-v">' + (f.valor != null ? eur(f.valor) : "—") + '</div><div class="cf-s">' + (c && !c.manual ? eur(c.precio) + " / part." : "") + (peso != null ? " · " + nf(peso, 1) + " %" : "") + "</div></div>" +
        '<div class="cf-num"><div class="cf-v ' + signoCls(varDia) + '">' + pct(varDia) + '</div><div class="cf-s ' + signoCls(f.cambioE) + '">' + (f.cambioE != null ? (f.cambioE >= 0 ? "+" : "−") + eur(Math.abs(f.cambioE)) + (c && c.estado === "fondo" ? " último VL" : " hoy") : "") + "</div></div>" +
        '<div class="cf-num"><div class="cf-v ' + signoCls(ganP) + '">' + (ganP != null ? (ganP >= 0 ? "+" : "−") + eur(Math.abs(ganP)) : "—") + '</div><div class="cf-s ' + signoCls(ganP) + '">' + (ganP != null && f.coste ? pct((ganP / f.coste) * 100) + " total" : "") + "</div></div>" +
        avisoDCA + "</div>";
    }).join(""); }
    h += '<p class="meta">Más apagadas: las que ahora no cotizan (mercado cerrado) y los fondos, que solo tienen un precio al día. Ganancia = valor actual − lo invertido (sin contar comisiones ni impuestos).</p>';
    cont.innerHTML = h;
  }

  /* ---------- Pestaña «Histórico» ---------- */
  function pintarHistorial() {
    const cont = $("#cart-hist"); if (!cont) return;
    const todo = (CALC.historial || []).filter((x) => x[1] > 0);
    if (!todo.length) { cont.innerHTML = '<p class="meta vacio">El histórico aparecerá cuando tengas posiciones con movimientos.</p>'; return; }
    const desde = ls.get(LS_HIST, null) || (C.ajustes && C.ajustes.historial_desde) || null;
    const rango = ls.get(LS_RANGO, "30");
    let xs = desde ? todo.filter((x) => x[0] >= desde) : todo;
    const ocultos = todo.length - xs.length;
    if (rango !== "todo") xs = xs.slice(-parseInt(rango, 10));
    const ini = xs[0], fin = xs[xs.length - 1];
    const aport = xs.slice(1).reduce((a, x) => a + (x[2] || 0), 0);
    const rentPeriodo = xs.slice(1).reduce((a, x) => a * (1 + (x[3] || 0) / 100), 1) - 1;
    let h = '<div class="cart-hist-cab"><div class="g-rangos" id="hist-rango">' + [["7", "7 días"], ["30", "1 mes"], ["90", "3 meses"], ["365", "1 año"], ["todo", "Todo"]].map(([k, t]) => '<button data-r="' + k + '"' + (k === rango ? ' class="on"' : "") + ">" + t + "</button>").join("") + "</div>" +
      '<div class="hist-res">En este periodo: <b class="' + signoCls(rentPeriodo) + '">' + pct(rentPeriodo * 100) + "</b> de rentabilidad · " + eur(fin[1] - ini[1]) + " de variación del valor" + (aport ? ", de los que " + eur(aport) + " son aportaciones" : "") + "</div></div>";
    h += '<div class="g-tarjeta"><div class="g-area grande" id="hist-graf"></div></div>';
    h += '<div class="tabla-scroll"><table class="hist-tabla"><thead><tr><th>Día</th><th>Valor</th><th>Rentabilidad del día</th><th>Variación</th><th>Aportaciones</th></tr></thead><tbody>' +
      xs.slice().reverse().map((x, i, arr) => { const ant = arr[i + 1]; const dv = ant ? x[1] - ant[1] - (x[2] || 0) : null;
        return "<tr><td>" + esc(new Date(x[0] + "T12:00:00").toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", year: "numeric" })) + '</td><td class="num">' + eur(x[1]) + '</td><td class="num ' + signoCls(x[3]) + '">' + pct(x[3]) +
          '</td><td class="num ' + signoCls(dv) + '">' + (dv != null ? (dv >= 0 ? "+" : "−") + eur(Math.abs(dv)) : "—") + '</td><td class="num">' + (x[2] ? eur(x[2]) : "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
    h += '<div class="hist-ocultar"><label>Ocultar los días anteriores a <input type="date" id="hist-desde" value="' + esc(desde || "") + '"></label>' +
      (desde ? ' <button class="btn sec peq-btn" id="hist-todo">Mostrar todo' + (ocultos ? " (" + ocultos + " días ocultos)" : "") + "</button>" : "") + "</div>";
    h += '<p class="meta">El histórico no se va acumulando: se recalcula cada vez a partir de tus movimientos y de los precios de cierre, así que ocupa muy poco aunque pasen años (unos 30 bytes por día). Ocultar días solo cambia lo que ves en este dispositivo. «Rentabilidad del día» no cuenta tus aportaciones como ganancia.</p>';
    cont.innerHTML = h;
    // gráfico del valor
    try {
      const LW = window.LightweightCharts, el = $("#hist-graf");
      if (grafHist) { grafHist.remove(); grafHist = null; }
      if (LW && el) {
        grafHist = LW.createChart(el, { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: getComputedStyle(document.documentElement).getPropertyValue("--ink2").trim() || "#b5b3ab" },
          grid: { vertLines: { visible: false }, horzLines: { color: "rgba(127,127,127,.15)" } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false }, handleScroll: false, handleScale: false });
        const sube = fin[1] >= ini[1];
        const s = grafHist.addAreaSeries({ lineColor: sube ? "#7fc79a" : "#ef8a80", topColor: sube ? "rgba(127,199,154,.3)" : "rgba(239,138,128,.3)", bottomColor: "rgba(0,0,0,0)", lineWidth: 2, priceFormat: { type: "custom", formatter: (v) => nf(v, 0) + " €" } });
        s.setData(xs.map((x) => ({ time: x[0], value: x[1] })));
        grafHist.timeScale().fitContent();
      }
    } catch (e) { /* sin gráfico */ }
    $("#hist-rango").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; ls.set(LS_RANGO, b.dataset.r); pintarHistorial(); };
    $("#hist-desde").onchange = (ev) => { ls.set(LS_HIST, ev.target.value || null); pintarHistorial(); };
    if ($("#hist-todo")) $("#hist-todo").onclick = () => { ls.set(LS_HIST, null); if (C.ajustes) C.ajustes.historial_desde = null; pintarHistorial(); };
  }

  function numES(t) {
    if (t == null || t === "") return null;
    let x = String(t).replace(/[€\s]/g, "");
    if (/,\d+$/.test(x)) x = x.replace(/\./g, "").replace(",", ".");   // formato español: 1.229,46
    const v = parseFloat(x); return isNaN(v) ? null : v;
  }
  function fechaDe(t) {
    const m = String(t || "").match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/) , iso = String(t || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return t;
    if (!m) return null;
    const a = m[3].length === 2 ? "20" + m[3] : m[3];
    return a + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  }

  /* ---------- Pestaña «Editar» ---------- */
  let B = null; // borrador
  let abierta = null, ultimoAlta = 0, avisoAlta = "";
  const LS_BROKER = "carteraBrokerDefecto";
  const nuevoId = () => "p" + Date.now().toString(36) + Math.floor(Math.random() * 1e3);
  function borrador() {
    if (!B) { const g = ls.get(LS_BORR, null);   // un borrador hecho sobre una versión anterior de la cartera ya no vale
      B = g && g._base === (C.actualizado || "") ? g : JSON.parse(JSON.stringify({ _base: C.actualizado || "", posiciones: C.posiciones || [], ajustes: C.ajustes || {} })); }
    return B;
  }
  function guardarLocal() { ls.set(LS_BORR, B); const n = $("#ed-sin"); if (n) n.hidden = false; }
  function pintarEditor() {
    const cont = $("#cart-ed"); if (!cont) return;
    const b = borrador(), bd = ls.get(LS_BROKER, "");
    let h = '<p class="intro peq">Elige la plataforma, busca el activo y mete sus participaciones. Los cambios se quedan en este dispositivo hasta que pulses <b>Guardar en la web</b>.</p>';
    h += '<div class="ed-add"><label class="ed-def">Plataforma de lo que añadas <select id="ed-broker-def"><option value="">— Sin plataforma —</option>' +
      BROKERS.map((x) => "<option" + (bd === x ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select></label>" +
      '<div class="q-caja"><input id="ed-q" type="search" placeholder="➕ Añadir acción, ETF o fondo: nombre, ticker o ISIN" autocomplete="off"><ul id="ed-sug" class="sugerencias" hidden></ul></div>' +
      '<button class="btn sec" id="ed-ef" title="Dinero sin invertir dentro de la plataforma">🪙 + Efectivo en la cartera</button>' +
      '<button class="btn sec" id="ed-rf">+ Renta fija, depósito o liquidez</button></div>';
    const brs = [...new Set(b.posiciones.map((p) => p.broker).filter(Boolean))];
    if (brs.length) { const ap = (b.ajustes && b.ajustes.aportado) || {};
      h += '<div class="ed-apo"><b>Aportado neto por plataforma</b> <span class="meta">(opcional: copia el «Invertido» que te da la plataforma; con él la ganancia total sale igual que en ella. Actualízalo cuando aportes o retires).</span>' +
        brs.map((x) => '<label>' + esc(x) + ' <input type="text" inputmode="decimal" class="num" data-apo="' + esc(x) + '" value="' + esc(ap[x] ?? "") + '" placeholder="Ej.: 3115,84"> €</label>').join("") + "</div>"; }
    if (avisoAlta) { h += '<p class="ed-ok">' + avisoAlta + "</p>"; avisoAlta = ""; }
    const orden = b.posiciones.map((p, i) => i).reverse();   // lo último que añades, arriba
    h += '<div class="ed-lista">' + (b.posiciones.length ? orden.map((i) => editorPos(b.posiciones[i], i)).join("") : '<p class="meta vacio">Aún no hay activos. Búscalos arriba.</p>') + "</div>";
    h += '<div class="ed-acc"><p id="ed-sin" class="cart-aviso"' + (ls.get(LS_BORR, null) ? "" : " hidden") + ">Tienes cambios sin guardar en la web (" + b.posiciones.length + " activos).</p>" +
      '<button class="btn" id="ed-guardar">Guardar en la web</button> <button class="btn sec" id="ed-descartar">Descartar cambios</button> <button class="btn sec" id="ed-vaciar">🗑 Vaciar cartera</button></div>' +
      '<p class="meta">Al guardar se abrirá GitHub con los datos ya escritos: solo tienes que pulsar «Create». Recuerda que la cartera queda a la vista en la web, como elegiste.</p>';
    cont.innerHTML = h;
    activarEditor();
  }
  function resumenPos(p) {
    if (MANUAL(p.tipo)) { const m = p.manual || {}; return m.valor != null ? eur(m.valor) + (m.tae ? " al " + nf(m.tae, 2) + " %" : "") : "Sin valor todavía"; }
    let n = 0, c = 0, imp = 0;
    (p.movimientos || []).forEach((m) => { const q = +m.participaciones || 0; if (q) { if (m.tipo === "venta") n -= q; else { n += q; c += q * (+m.precio || 0); } } else if (m.importe) imp++; });
    const per = (p.periodicas || []).length;
    if (!n && !imp && !per) return '<span class="neg">Sin participaciones: pulsa «Editar»</span>';
    return (n ? nf(n, n % 1 ? 4 : 0) + " part." + (c ? " · invertido " + eur(c) : "") : "") + (imp ? (n ? " · " : "") + imp + " compra(s) por importe" : "") + (per ? (n || imp ? " · " : "") + per + " aportación(es) periódica(s)" : "");
  }
  function editorPos(p, i) {
    const manual = MANUAL(p.tipo);
    const abiertaEsta = abierta === p.id;
    if (!abiertaEsta) return '<div class="ed-pos plegada" data-i="' + i + '"><div class="ed-cab">' + bandera(p) + '<div class="ed-res"><b>' + esc(p.nombre) + "</b>" +
      (p.broker ? ' <span class="tipo-b">' + esc(p.broker) + "</span>" : "") + '<div class="cf-s">' + (p.isin ? esc(p.isin) + " · " : "") + resumenPos(p) + "</div></div>" +
      '<button class="btn sec peq-btn" data-acc="abrir">✎ Editar</button><button class="ed-x" data-acc="quitar" title="Quitar de la cartera">✕</button></div></div>';
    let h = '<div class="ed-pos abierta" data-i="' + i + '"><div class="ed-cab">' + bandera(p) + '<div class="ed-res"><b>' + esc(p.nombre) + '</b> <button class="ed-lnk" data-acc="renombrar">renombrar</button><div class="cf-s">' + (p.isin ? esc(p.isin) : "") + "</div></div>" +
      '<select data-f="tipo" aria-label="Tipo">' + Object.entries(TIPO).map(([k, t]) => '<option value="' + k + '"' + (p.tipo === k ? " selected" : "") + ">" + t + "</option>").join("") + "</select>" +
      '<button class="btn sec peq-btn" data-acc="cerrar">Listo ▴</button><button class="ed-x" data-acc="quitar" title="Quitar de la cartera">✕</button></div>' +
      '<div class="ed-broker"><label>Plataforma <select data-f="broker"><option value="">— Elige —</option>' + BROKERS.map((x) => '<option' + (p.broker === x ? " selected" : "") + ">" + esc(x) + "</option>").join("") +
      '<option value="__otra"' + (p.broker && !BROKERS.includes(p.broker) ? " selected" : "") + ">Otra…</option></select></label>" +
      (p.broker && !BROKERS.includes(p.broker) ? '<input data-f="broker" class="ed-broker-otra" value="' + esc(p.broker) + '" placeholder="Nombre de la plataforma">' : "") + "</div>";
    if (manual) {
      const m = p.manual || {};
      if (p.tipo === "efectivo") return h + '<div class="ed-man"><label>Saldo (€) <input type="text" inputmode="decimal" class="num" data-m="valor" value="' + esc(m.valor ?? "") + '" placeholder="Ej.: 23,45"></label>' +
        '<label>A fecha de <input type="date" data-m="desde" value="' + esc(m.desde || "") + '"></label></div><p class="meta">Dinero que queda dentro de la plataforma sin invertir (para la próxima aportación o las comisiones). Cuenta en el valor de la cartera y en el total de su plataforma, pero no da rentabilidad; cuando cambie, pon el saldo nuevo.</p></div>';
      h += '<div class="ed-man"><label>Valor (€) <input type="text" inputmode="decimal" class="num" data-m="valor" value="' + esc(m.valor ?? "") + '"></label><label>TAE (%) <input type="text" inputmode="decimal" class="num" data-m="tae" value="' + esc(m.tae ?? "") + '"></label>' +
        '<label>Desde <input type="date" data-m="desde" value="' + esc(m.desde || "") + '"></label><label>Vence <input type="date" data-m="vencimiento" value="' + esc(m.vencimiento || "") + '"></label></div>';
      return h + "</div>";
    }
    const fmtN = (v, d) => (v == null || v === "" ? "" : String(Math.round(v * Math.pow(10, d)) / Math.pow(10, d)));
    h += '<table class="ed-movs"><thead><tr><th>Fecha</th><th>Tipo</th><th>Participaciones</th><th>Precio por participación (€)</th><th>o importe total (€)</th><th></th></tr></thead><tbody>' +
      (p.movimientos || []).map((m, j) => {
        const total = m.nota === "total";
        return (total ? '<tr class="ed-tot-lab"><td colspan="6">📌 Posición actual: participaciones totales y coste medio (o lo invertido). La fecha marca desde cuándo empieza el histórico: lo más fiel es la de hoy.</td></tr>' : "") +
          '<tr data-j="' + j + '"' + (total ? ' class="ed-tot"' : "") + '><td><input type="date" data-v="fecha" value="' + esc(m.fecha) + '"></td><td><select data-v="tipo"><option value="compra">' + (total ? "Posición" : "Compra") + '</option><option value="venta"' + (m.tipo === "venta" ? " selected" : "") + ">Venta</option></select></td>" +
          '<td><input type="text" inputmode="decimal" class="num" data-v="participaciones" value="' + esc(m.participaciones ?? "") + '" placeholder="' + (total ? "Ej.: 103,92" : m.importe ? "se calculan" : "") + '"></td>' +
          '<td><input type="text" inputmode="decimal" class="num" data-v="precio" value="' + esc(fmtN(m.precio, 6)) + '" placeholder="' + (total ? "Coste medio" : "") + '"></td>' +
          '<td><input type="text" inputmode="decimal" class="num" data-v="importe" value="' + esc(m.precio != null && m.participaciones ? fmtN(m.precio * m.participaciones, 2) : m.importe ?? "") + '" placeholder="' + (total ? "Invertido" : "") + '"></td>' +
          '<td><button class="ed-x" data-acc="quitar-mov" title="Quitar">✕</button></td></tr>';
      }).join("") + "</tbody></table>";
    h += '<div class="ed-prev" data-isin="' + esc(p.isin || "") + '"></div>';
    h += (p.periodicas || []).map((r, j) => '<div class="ed-per" data-j="' + j + '">🔁 Aportación periódica: <label><input type="text" inputmode="decimal" class="num" data-p="importe" value="' + esc(r.importe) + '"> €</label> el día <label><input type="number" min="1" max="28" data-p="dia" value="' + esc(r.dia) + '"></label> de cada mes, desde <input type="date" data-p="desde" value="' + esc(r.desde) + '"> hasta <input type="date" data-p="hasta" value="' + esc(r.hasta || "") + '"> <span class="cf-s">(vacío = hoy)</span> <button class="ed-x" data-acc="quitar-per" title="Quitar">✕</button></div>').join("");
    h += '<div class="ed-botones"><button class="btn sec peq-btn" data-acc="mov">+ Compra o venta</button><button class="btn sec peq-btn" data-acc="medio">+ Total y precio medio</button><button class="btn sec peq-btn" data-acc="per">+ Aportación periódica (DCA)</button><button class="btn sec peq-btn" data-acc="pegar">📋 Pegar varias compras</button></div>' +
      '<div class="ed-pegar" hidden><p class="cf-s">Una compra por línea: <b>fecha; importe en €</b> y, si la tienes, <b>; participaciones</b>. Ejemplos:<br>05/03/2025; 150<br>07/04/2025; 200; 16,53<br>Si no pones participaciones, se calculan con el precio (valor liquidativo) de ese día. Para una venta, empieza la línea con «V».</p>' +
      '<textarea rows="6" placeholder="05/03/2025; 150"></textarea><div><button class="btn peq-btn" data-acc="pegar-ok">Añadir estas compras</button> <span class="ed-pegar-res cf-s"></span></div></div>';
    return h + "</div>";
  }
  // Comprobación al momento: lo que suman los movimientos y lo que vale hoy, para cotejarlo con el bróker
  async function previa(pd, p) {
    const el = pd && pd.querySelector(".ed-prev"); if (!el || !p || MANUAL(p.tipo)) return;
    let n = 0, coste = 0, porImporte = 0;
    const dd = p.isin ? await window.datosVivo("data/precios/" + p.isin + ".json").catch(() => null) : null;
    const serie = {};
    if (dd && dd.diario) dd.diario.forEach(([t, v]) => (serie[new Date((t + 43200) * 1000).toISOString().slice(0, 10)] = v));
    const precioDia = (f) => { const ks = Object.keys(serie).filter((k) => k >= f).sort(); return ks.length && (new Date(ks[0]) - new Date(f)) / 864e5 <= 7 ? serie[ks[0]] : null; };
    (p.movimientos || []).slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).forEach((m) => {
      let q = +m.participaciones || 0;
      let precio = +m.precio || 0;
      if (!q && m.importe) { const pr = precioDia(m.fecha); if (pr) { q = m.importe / pr; precio = pr; porImporte++; } }
      if (!q) return;
      m = Object.assign({}, m, { precio });
      if (m.tipo === "venta") { if (n) coste -= coste * Math.min(1, q / n); n -= q; } else { n += q; coste += q * (+m.precio || 0); }
    });
    const per = (p.periodicas || []).length;
    if (!n && !per) { el.innerHTML = ""; return; }
    const d = dd;
    const pr = d && d.ultimo, valor = pr ? n * pr : null, g = valor != null && coste ? (valor / coste - 1) * 100 : null;
    const fecha = d && d.ultima_hora ? new Date(d.ultima_hora * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "short" }) : "";
    el.innerHTML = n ? "✓ Con estos datos: <b>" + nf(n, 4) + " participaciones</b> · invertido <b>" + eur(coste) + "</b>" + (n ? " (coste medio " + nf(coste / n, 4) + " €)" : "") +
      (valor != null ? " · valor con el último precio (" + eur(pr, 4) + ", " + esc(fecha) + "): <b>" + eur(valor) + '</b> <span class="' + signoCls(g) + '">' + pct(g) + "</span>" : p.isin ? " · el valor aparecerá cuando su cotización esté dada de alta" : "") +
      (porImporte ? '<br><span class="cf-s">' + porImporte + " movimiento(s) por importe: participaciones calculadas con el valor liquidativo de su fecha (pueden diferir un poco de las de tu bróker por comisiones o por la fecha exacta de ejecución).</span>" : "") +
      (per ? '<br><span class="cf-s">Más las aportaciones periódicas, que el bot calcula con el precio de cada fecha.</span>' : "")
      : '<span class="cf-s">Las aportaciones periódicas las calcula el bot con el precio de cada fecha al guardar.</span>';
  }
  function activarEditor() {
    const cont = $("#cart-ed"), b = borrador();
    // buscador para añadir
    const inp = $("#ed-q"), ul = $("#ed-sug"); let sugs = [];
    inp.oninput = () => A().cargarIndice().then(() => {
      const q = inp.value.trim(); sugs = q.length >= 2 ? A().buscarNombre(q).slice(0, 8) : [];
      const isin = q.toUpperCase().replace(/\s+/g, "");
      if (/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin) && !sugs.some((x) => x.isin === isin)) sugs.unshift({ n: isin, isin, t: "F", s: "", porIsin: true });
      ul.innerHTML = sugs.map((x, i) => '<li data-i="' + i + '">' + (x.porIsin
        ? '<span class="s-nom">➕ Añadir el ISIN ' + esc(x.isin) + '</span><span class="s-meta">No está en la lista de nombres (los fondos de inversión casi nunca lo están). Se añade como fondo y el nombre real se completa al guardar.</span>'
        : '<span class="s-nom">' + esc(x.n) + '</span><span class="s-meta">' + esc({ A: "Acción", E: "ETF", F: "Fondo" }[x.t] || "") + " · " + esc(x.isin) + "</span>") + "</li>").join("") +
        (q.length >= 3 && !sugs.length ? '<li class="s-pie">Sin coincidencias. Si es un fondo de inversión, pega su ISIN completo (12 caracteres).</li>' : "");
      ul.hidden = !sugs.length && q.length < 3;
    });
    ul.onmousedown = (ev) => {
      const li = ev.target.closest("li[data-i]"); if (!li) return; ev.preventDefault(); ev.stopPropagation();
      if (Date.now() - ultimoAlta < 800) return;   // evita añadir dos veces con el mismo clic
      ultimoAlta = Date.now();
      const x = sugs[+li.dataset.i], ya = b.posiciones.find((p) => p.isin && p.isin === x.isin);
      if (ya) { abierta = ya.id; avisoAlta = "«" + esc(ya.nombre) + "» ya estaba en tu cartera: lo tienes abierto abajo."; pintarEditor(); enfocar(); return; }
      const tipo = { A: "accion", E: "etf", F: "fondo" }[x.t] || "accion", hoy = new Date().toISOString().slice(0, 10);
      const nueva = { id: nuevoId(), isin: x.isin, nombre: x.n, tipo, movimientos: [{ fecha: hoy, tipo: "compra", participaciones: null, precio: null, nota: "total" }] };
      const bd = ls.get(LS_BROKER, ""); if (bd) nueva.broker = bd;
      b.posiciones.push(nueva); abierta = nueva.id;
      avisoAlta = "✓ Añadido «" + esc(x.n) + "»" + (bd ? " en " + esc(bd) : "") + ". Pon sus participaciones y lo invertido, y busca el siguiente arriba.";
      guardarLocal(); pintarEditor(); enfocar();
    };
    $("#ed-ef").onclick = () => { const bd = ls.get(LS_BROKER, "");
      const ya = b.posiciones.find((p) => p.tipo === "efectivo" && (p.broker || "") === bd);
      if (ya) { abierta = ya.id; avisoAlta = "Ya tienes el efectivo de " + esc(bd || "esta cartera") + ": actualiza su saldo."; pintarEditor(); enfocar(); return; }
      const n = { id: nuevoId(), nombre: "Efectivo sin invertir", tipo: "efectivo", manual: { valor: null, tae: 0, desde: new Date().toISOString().slice(0, 10) } };
      if (bd) n.broker = bd; b.posiciones.push(n); abierta = n.id; avisoAlta = bd ? "" : "Elige su plataforma abajo (p. ej. MyInvestor · Cartera Metal)."; guardarLocal(); pintarEditor(); enfocar(); };
    $("#ed-broker-def").onchange = (ev) => ls.set(LS_BROKER, ev.target.value || "");
    $("#ed-rf").onclick = () => { const n = { id: nuevoId(), nombre: "Depósito / renta fija", tipo: "rf", manual: { valor: null, tae: null, desde: new Date().toISOString().slice(0, 10) } }; const bd = ls.get(LS_BROKER, ""); if (bd) n.broker = bd; b.posiciones.push(n); abierta = n.id; guardarLocal(); pintarEditor(); enfocar(); };
    cont.oninput = cont.onchange = (ev) => {
      const t = ev.target;
      if (t.dataset.apo) { b.ajustes = b.ajustes || {}; const ap = (b.ajustes.aportado = b.ajustes.aportado || {}); const v = numES(t.value); if (v == null) delete ap[t.dataset.apo]; else ap[t.dataset.apo] = v; guardarLocal(); return; }
      const pd = t.closest(".ed-pos"); if (!pd || t === inp) return;
      const p = b.posiciones[+pd.dataset.i];
      if (t.dataset.f === "broker" && t.value === "__otra") { p.broker = "Otra plataforma"; guardarLocal(); pintarEditor(); return; }
      if (t.dataset.f) { p[t.dataset.f] = t.value; if (t.dataset.f === "tipo" && ev.type === "change") { if (MANUAL(t.value) && !p.manual) p.manual = { valor: null, tae: null, desde: new Date().toISOString().slice(0, 10) }; guardarLocal(); pintarEditor(); return; } }
      if (t.dataset.m) { p.manual = p.manual || {}; p.manual[t.dataset.m] = t.classList.contains("num") ? numES(t.value) : t.value; }
      if (t.dataset.v) {
        const tr = t.closest("tr"), m = p.movimientos[+tr.dataset.j], val = t.classList.contains("num") ? numES(t.value) : t.value;
        if (t.dataset.v === "importe") {   // importe total -> precio por participación con todos los decimales
          if (val != null && m.participaciones) { m.precio = Math.round((val / m.participaciones) * 1e6) / 1e6; delete m.importe; }
          else m.importe = val;   // sin participaciones: se calculan con el precio de ese día
          const ip = tr.querySelector('[data-v="precio"]'); if (ip && m.precio != null) ip.value = String(m.precio);
        } else {
          m[t.dataset.v] = val;
          const ii = tr.querySelector('[data-v="importe"]');
          if (ii && document.activeElement !== ii && m.precio != null && m.participaciones) ii.value = String(Math.round(m.precio * m.participaciones * 100) / 100);
        }
        previa(pd, p);
      }
      if (t.dataset.p) { const r = p.periodicas[+t.closest(".ed-per").dataset.j]; r[t.dataset.p] = t.classList.contains("num") ? numES(t.value) : t.type === "number" ? (t.value === "" ? null : +t.value) : t.value || null; }
      guardarLocal();
    };
    cont.onclick = (ev) => {
      const bt = ev.target.closest("[data-acc]"); if (!bt) return;
      const pd = bt.closest(".ed-pos"), p = pd && b.posiciones[+pd.dataset.i], hoy = new Date().toISOString().slice(0, 10);
      const a = bt.dataset.acc;
      if (a === "abrir") { abierta = p.id; pintarEditor(); enfocar(); return; }
      if (a === "cerrar") { abierta = null; pintarEditor(); return; }
      if (a === "renombrar") { const t = pd.querySelector(".ed-res b"); const inpN = document.createElement("input"); inpN.className = "ed-nom"; inpN.value = p.nombre; t.replaceWith(inpN); inpN.focus(); inpN.select();
        const fin = () => { p.nombre = inpN.value.trim() || p.nombre; guardarLocal(); pintarEditor(); }; inpN.onblur = fin; inpN.onkeydown = (e) => { if (e.key === "Enter") inpN.blur(); }; return; }
      if (a === "quitar") { if (!confirmarQuitar(p)) return; b.posiciones.splice(+pd.dataset.i, 1); if (abierta === p.id) abierta = null; }
      else if (a === "mov") (p.movimientos = p.movimientos || []).push({ fecha: hoy, tipo: "compra", participaciones: null, precio: null });
      else if (a === "medio") (p.movimientos = p.movimientos || []).push({ fecha: hoy, tipo: "compra", participaciones: null, precio: null, nota: "total" });
      else if (a === "per") (p.periodicas = p.periodicas || []).push({ importe: 100, dia: 5, desde: hoy.slice(0, 8) + "01", hasta: null });
      else if (a === "pegar") { const z = pd.querySelector(".ed-pegar"); z.hidden = !z.hidden; if (!z.hidden) z.querySelector("textarea").focus(); return; }
      else if (a === "pegar-ok") {
        const z = pd.querySelector(".ed-pegar"), res = z.querySelector(".ed-pegar-res"), nuevos = [], malas = [];
        z.querySelector("textarea").value.split(/\n+/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
          const venta = /^v\b|^v[;\s]/i.test(l), partes = l.replace(/^v[;\s]*/i, "").split(/[;\t|]+/).map((x) => x.trim());
          const f = fechaDe(partes[0]), imp = numES(partes[1]), part = numES(partes[2]);
          if (!f || (imp == null && part == null)) { malas.push(l); return; }
          const m = { fecha: f, tipo: venta ? "venta" : "compra" };
          if (part) { m.participaciones = part; if (imp != null) m.precio = Math.round((imp / part) * 1e6) / 1e6; } else m.importe = imp;
          nuevos.push(m);
        });
        if (!nuevos.length) { res.textContent = "No he entendido ninguna línea. Formato: 05/03/2025; 150"; return; }
        (p.movimientos = p.movimientos || []).push(...nuevos);
        p.movimientos.sort((x, y) => String(x.fecha).localeCompare(String(y.fecha)));
        guardarLocal(); pintarEditor();
        if (malas.length) setTimeout(() => { const r = $('.ed-pos[data-i="' + pd.dataset.i + '"] .ed-prev'); if (r) r.insertAdjacentHTML("beforebegin", '<p class="cart-aviso">No he entendido ' + malas.length + " línea(s): " + malas.slice(0, 3).map(esc).join(" · ") + "</p>"); }, 50);
        return;
      }
      else if (a === "quitar-mov") p.movimientos.splice(+bt.closest("tr").dataset.j, 1);
      else if (a === "quitar-per") p.periodicas.splice(+bt.closest(".ed-per").dataset.j, 1);
      guardarLocal(); pintarEditor();
    };
    cont.querySelectorAll(".ed-pos").forEach((pd) => previa(pd, b.posiciones[+pd.dataset.i]));
    $("#ed-guardar").onclick = guardarWeb;
    $("#ed-descartar").onclick = () => { ls.set(LS_BORR, null); B = null; pintarEditor(); };
    $("#ed-vaciar").onclick = (ev) => { const bt = ev.currentTarget;
      if (!bt.dataset.ok) { bt.dataset.ok = 1; bt.textContent = "Pulsa otra vez para quitar los " + b.posiciones.length + " activos"; setTimeout(() => { if (bt.isConnected) { delete bt.dataset.ok; bt.textContent = "🗑 Vaciar cartera"; } }, 4000); return; }
      b.posiciones = []; abierta = null; avisoAlta = "Cartera vaciada en este dispositivo. Pulsa «Guardar en la web» para aplicarlo (o «Descartar cambios» para deshacer)."; guardarLocal(); pintarEditor(); };
  }
  function enfocar() {
    setTimeout(() => {
      const card = $("#cart-ed .ed-pos.abierta"); if (!card) { const q = $("#ed-q"); if (q) q.focus(); return; }
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      const vac = [...card.querySelectorAll('input[data-v="participaciones"], input[data-m="valor"]')].find((x) => !x.value);
      if (vac) vac.focus({ preventScroll: true });
    }, 60);
  }
  function confirmarQuitar(p) { return window.confirm ? true : true; } // sin diálogos del navegador: se puede deshacer con «Descartar cambios»

  function guardarWeb() {
    const b = borrador();
    const datos = { posiciones: b.posiciones.map((p) => { const q = Object.assign({}, p); ["movimientos", "periodicas"].forEach((k) => { if (q[k] && !q[k].length) delete q[k]; }); return q; }), ajustes: b.ajustes || {} };
    const json = JSON.stringify(datos);
    // resumen legible de lo que cambia respecto a lo publicado (los datos siempre llevan la cartera entera)
    const antes = {}; (C.posiciones || []).forEach((p) => (antes[p.id] = JSON.stringify(p)));
    const ids = new Set(datos.posiciones.map((p) => p.id)), cambios = [];
    datos.posiciones.forEach((p) => { if (!antes[p.id]) cambios.push("➕ Añadir " + p.nombre + (p.broker ? " (" + p.broker + ")" : "")); else if (antes[p.id] !== JSON.stringify(p)) cambios.push("✏️ Cambiar " + p.nombre); });
    (C.posiciones || []).forEach((p) => { if (!ids.has(p.id)) cambios.push("➖ Quitar " + p.nombre); });
    if (JSON.stringify((C.ajustes || {}).aportado || {}) !== JSON.stringify((datos.ajustes || {}).aportado || {})) cambios.push("✏️ Cambiar el aportado neto");
    const resumen = (cambios.length ? "Cambios:\n" + cambios.map((x) => "- " + x).join("\n") : "Sin cambios respecto a lo publicado.") +
      "\n\n(Abajo va la cartera completa, " + datos.posiciones.length + " activos: es normal que salgan también los que no cambias; los que no tocas se quedan igual.)\n\n";
    const cuerpo = resumen + "Datos de mi cartera (los aplica el bot automáticamente; no edites este texto):\n\n```json\n" + json + "\n```";
    const base = "https://github.com/" + repo() + "/issues/new?title=" + encodeURIComponent("Cartera: actualizar");
    const url = base + "&body=" + encodeURIComponent(cuerpo);
    const msg = $("#ed-sin");
    if (url.length < 7800) { window.open(url, "_blank", "noopener"); }
    else {
      // demasiado largo para un enlace: se copia y se pega en la petición
      (navigator.clipboard ? navigator.clipboard.writeText(cuerpo) : Promise.reject()).then(() => {
        window.open(base + "&body=" + encodeURIComponent("Pega aquí los datos (Ctrl+V) y pulsa «Create»."), "_blank", "noopener");
        if (msg) msg.textContent = "Los datos son largos: los he copiado. En GitHub, borra el texto del cuadro, pega (Ctrl+V) y pulsa «Create».";
      }).catch(() => { if (msg) { msg.hidden = false; msg.textContent = "No he podido copiar los datos automáticamente."; } });
    }
    if (msg) { msg.hidden = false; if (url.length < 7800) msg.textContent = "Petición abierta en GitHub: pulsa «Create». En 2–3 minutos se aplica; después recarga esta página."; }
    ls.set(LS_BORR + "_enviado", Date.now());
  }

  /* ---------- Montaje ---------- */
  async function mostrar() {
    const raiz = $("#cartera"); if (!raiz) return;
    clearInterval(temporizador);
    raiz.innerHTML = '<p class="cargando">Cargando tu cartera…</p>';
    await A().cargarDatos; await A().cargarFX;
    await cargar();
    // si lo enviado ya está aplicado, se limpia el borrador
    const env = ls.get(LS_BORR + "_enviado", 0);
    if (env && C.actualizado && new Date(C.actualizado).getTime() > env) { ls.set(LS_BORR, null); ls.set(LS_BORR + "_enviado", null); B = null; }
    const PEST = [["mia", "Mi cartera"], ["historico", "Histórico"], ["editar", "Editar"], ["correlacion", "Correlaciones"]];
    let act = (location.hash.split("/")[2] || ls.get(LS_PEST, "mia"));
    if (!PEST.some((p) => p[0] === act)) act = "mia";
    if (!(C.posiciones || []).length && act !== "correlacion") act = "editar";
    raiz.innerHTML = '<div id="cart-pest"><nav class="ag-pest" role="tablist">' + PEST.map(([id, t]) => '<button role="tab" data-p="' + id + '"' + (id === act ? ' class="on"' : "") + ">" + t + "</button>").join("") + "</nav>" +
      '<div class="ag-panel" data-p="mia"' + (act === "mia" ? "" : " hidden") + '><div id="cart-pos"></div></div>' +
      '<div class="ag-panel" data-p="historico"' + (act === "historico" ? "" : " hidden") + '><div id="cart-hist"></div></div>' +
      '<div class="ag-panel" data-p="editar"' + (act === "editar" ? "" : " hidden") + '><div id="cart-ed"></div></div>' +
      '<div class="ag-panel" data-p="correlacion"' + (act === "correlacion" ? "" : " hidden") + ">" + ($("#cartera-corr") ? $("#cartera-corr").innerHTML : "") + "</div></div>";
    A().pestanas($("#cart-pest"), (id) => { ls.set(LS_PEST, id); history.replaceState(null, "", "#/cartera/" + id); if (id === "historico") pintarHistorial(); });
    raiz.onclick = (ev) => {
      const b = ev.target.closest("[data-ir]"); if (b) { $('#cart-pest .ag-pest button[data-p="' + b.dataset.ir + '"]').click(); return; }
      const gb = ev.target.closest("[data-grupo]");
      if (gb) { const g = gb.dataset.grupo, bl = gb.parentNode, l = bl.querySelector(".cart-lista"), ab = l.hidden;
        l.hidden = !ab; bl.classList.toggle("abierto", ab); gb.setAttribute("aria-expanded", ab);
        if (ab) abiertos[g] = 1; else delete abiertos[g]; ls.set(LS_ABIERTOS, abiertos);
        if (ab) setTimeout(() => l.scrollIntoView({ behavior: "smooth", block: "nearest" }), 30); return; }
      const q = ev.target.closest("[data-quitar]");
      if (q) { const p = (C.posiciones || []).find((x) => x.id === q.dataset.quitar); if (!p) return;
        q.parentNode.innerHTML = '¿Quitar «' + esc(p.nombre) + '»? <button class="cf-quitar si" data-si="' + esc(p.id) + '">Sí, quitar</button> <button class="cf-quitar" data-no="1">No</button>'; return; }
      if (ev.target.closest("[data-no]")) { pintarPosiciones(); return; }
      const si = ev.target.closest("[data-si]");
      if (si) { const bb = borrador(); bb.posiciones = bb.posiciones.filter((x) => x.id !== si.dataset.si); guardarLocal(); guardarWeb(); pintarEditor();
        const fila = si.closest(".cart-fila"); fila.classList.add("apagado");
        si.parentNode.innerHTML = '<b>Petición abierta en GitHub: pulsa «Create».</b> En 2–3 min desaparece (recarga la página).'; }
    };
    await pintarPosiciones();
    pintarHistorial();
    pintarEditor();
    temporizador = setInterval(async () => {
      if (!document.getElementById("cart-pos") || $("#v-cartera").hidden) { clearInterval(temporizador); return; }
      await cargar(true); pintarPosiciones();
    }, 60000);
  }
  window.Cartera = { mostrar };
})();
