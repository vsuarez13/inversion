/* Mi panel de inversión · lógica de la web (sin librerías) */
(function () {
  "use strict";
  const C = window.CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const oscuro = () => true; // la web usa siempre modo oscuro
  const nf = (n, d = 2) => (n == null || isNaN(n) ? null : new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n));
  const fechaES = (s) => { if (!s) return ""; const d = new Date(s.length === 10 ? s + "T12:00:00" : s); return isNaN(d) ? s : d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" }); };
  const ahoraES = () => new Date().toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

  let DB = null, RATIOS = null, SECT = null, UNI = null, ANA = {}, RY = {};
  const cargarVer = window.datosVivo("data/verificacion.json").catch(() => null);
  let DAM = null, DMAP = null, COMP = {}, IND_ES = {};
  let cargarSectP = null;
  const cargarSect = () => cargarSectP || (cargarSectP = Promise.all([
    fetch("data/damodaran.json").then((r) => r.json()).catch(() => null),
    fetch("data/damodaran_mapa.json").then((r) => r.json()).catch(() => null),
    fetch("data/competidores.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("data/industrias_es.json").then((r) => r.json()).catch(() => ({}))
  ]).then(([d, m, c, es]) => { DAM = d; DMAP = m; COMP = c || {}; IND_ES = es || {}; }));
  let TES = {};
  const cargarDatos = Promise.all([
    fetch("data/empresas.json").then((r) => r.json()),
    fetch("data/ratios.json").then((r) => r.json()),
    fetch("data/sectores.json").then((r) => r.json()),
    fetch("data/empresas_auto.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ empresas: {} })),
    fetch("data/universo.json").then((r) => r.json()),
    fetch("data/analistas.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("data/ratios_yahoo.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("data/tesis.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}))
  ]).then(([e, r, s, a, u, an, ry, te]) => { ANA = an || {}; RY = ry || {}; TES = (te && te.tesis) || {}; DB = e; RATIOS = r; SECT = s; UNI = u; Object.keys(a.empresas || {}).forEach((k) => { if (!DB.empresas[k]) DB.empresas[k] = a.empresas[k]; }); });

  /* ---------- Conversión a euros ---------- */
  let FXR = { EUR: 1 };
  const cargarFX = window.datosVivo("data/precios/_fx.json").then((f) => { FXR = Object.assign({ EUR: 1 }, f.eur_a || {}); }).catch(() => {});
  function aEUR(v, divisa) {
    if (v == null || isNaN(v)) return null;
    let m = divisa || "EUR", k = 1;
    if (m === "GBp" || m === "GBX") { m = "GBP"; k = 0.01; }
    const t = FXR[m];
    return t ? (v * k) / t : null;
  }

  /* ---------- Validación de ISIN (dígito de control) ---------- */
  function isinValido(isin) {
    if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return false;
    const s = isin.slice(0, 11).split("").map((c) => parseInt(c, 36)).join("");
    let t = 0;
    s.split("").reverse().forEach((d, i) => { let x = +d; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } t += x; });
    return (10 - (t % 10)) % 10 === +isin[11];
  }

  /* ---------- Widgets de TradingView ---------- */
  function widget(cont, archivo, cfg) {
    cont.innerHTML = '<div class="tradingview-widget-container__widget"></div>';
    const s = document.createElement("script");
    s.src = "https://s3.tradingview.com/external-embedding/" + archivo;
    s.async = true;
    s.text = JSON.stringify(Object.assign({ locale: "es", colorTheme: oscuro() ? "dark" : "light", isTransparent: true }, cfg));
    cont.appendChild(s);
  }

  /* ---------- Aviso de actualización ---------- */
  function aviso() {
    fetch("data/actualizacion.json", { cache: "no-store" }).then((r) => r.json()).then((a) => {
      const visto = store.get("visto", null);
      const nuevo = visto !== a.fecha;
      const el = $("#aviso");
      const det = [];
      if (a.nuevas && a.nuevas.length && !a.resumen) det.push("nuevas: " + a.nuevas.map(esc).join(", "));
      if (a.actualizadas && a.actualizadas.length) det.push(a.actualizadas.length + " empresas actualizadas");
      el.innerHTML = '<div class="wrap"><div>' + (nuevo ? "<b>Novedades desde tu última visita.</b> " : "") +
        "Última actualización: <b>" + esc(new Date(a.fecha).toLocaleString("es-ES", { dateStyle: "full", timeStyle: "short" })) + "</b>. " +
        esc(a.resumen || "") + (det.length ? " (" + det.join(" · ") + ")" : "") + '</div><button type="button" aria-label="Cerrar aviso">×</button></div>';
      el.hidden = false;
      if (!nuevo) el.style.background = "var(--panel)";
      $("button", el).onclick = () => { store.set("visto", a.fecha); el.hidden = true; };
    }).catch(() => {});
  }

  /* ---------- Portada ---------- */
  let portadaLista = false, tarjetas = [], rangoAct = store.get("rango", "sesion"), modoAct = "mercado";
  function portada() {
    cargarDatos.then(() => {
      const emp = DB.empresas;
      const t = "Actualizar todo", b = "Renueva ya los ratios de todas las fichas automáticas, la opinión de los analistas y la composición de los ETF y fondos (sin esperar a la actualización semanal o diaria).";
      const urlTodo = "https://github.com/" + (C.repo || "") + "/issues/new?title=" + encodeURIComponent(t) + "&body=" + encodeURIComponent(b);
      $("#actualizar-todo").innerHTML = '<a class="btn sec peq-btn" href="' + urlTodo + '" target="_blank" rel="noopener">↻ Actualizar todo</a><span class="meta">Precios cada 5 min en horario de mercado · analistas cada día · ratios automáticos y composición de ETF cada semana · empresas de EE. UU.: ratios en vivo de Finnhub. Con el botón renuevas todo ahora (tarda unos 3 minutos).<br><b class="act-aviso">Se abrirá GitHub con la petición ya escrita: pulsa el botón verde «Create» para confirmarla. Si cierras la pestaña sin pulsarlo, no se actualiza nada.</b></span><span class="act-horas" id="act-horas"></span>';
      horasActualizacion();
      if (portadaLista) return;
      portadaLista = true;
      $("#rangos").innerHTML = Grafico.RANGOS.map(([k, t]) => '<button type="button" data-r="' + k + '"' + (k === rangoAct ? ' class="on"' : "") + ">" + t + "</button>").join("");
      $("#rangos").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; rangoAct = b.dataset.r; store.set("rango", rangoAct); marcar("#rangos", b); tarjetas.forEach((t) => t.then((g) => g.rango(rangoAct))); };
      $("#modo").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; modoAct = b.dataset.m; marcar("#modo", b); $("#hint-futuros").hidden = modoAct !== "futuro"; pintarIndices(); };
      $("#modo").onmouseenter = () => { $("#hint-futuros").hidden = false; };
      $("#modo").onmouseleave = () => { $("#hint-futuros").hidden = modoAct !== "futuro"; };
      pintarIndices();
      pintarComprobacion();
      fetch("data/resumen_diario.json", { cache: "no-store" }).then((r) => r.json()).then((r) => {
        const el = $("#resumen-portada"); if (!el || !r || !r.claves || !r.claves.length) return;
        if (Date.now() - new Date(r.fecha).getTime() > 36 * 3600e3) return;
        el.hidden = false;
        el.innerHTML = '<a href="#/agenda/resumen">📰 <b>Resumen del día:</b> ' + esc(r.titular || r.claves[0].titulo) + " <span>Leer ↗</span></a>";
      }).catch(() => {});
      window.datosVivo("data/precios/_estado.json").then((e) => {
        $("#meta-indices").textContent = "Datos: Yahoo Finance · última actualización " + new Date(e.actualizado).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) + " (cada 5 min de 7:00 a 23:00, lunes a viernes; Yahoo va unos 15 min por detrás según la bolsa)";
      }).catch(() => { $("#meta-indices").textContent = "Los datos se están generando: aparecerán en unos minutos."; });
    });
  }
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  function horasActualizacion() {
    const j = (u) => fetch(u, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    Promise.all([j("data/programacion.json"), j("data/ultima_manual.json")]).then(([pr, um]) => {
      const el = $("#act-horas"); if (!el) return;
      const h = [];
      const rs = pr && pr.revision_semanal;
      if (rs) h.push("Revisión semanal programada: <b>cada " + esc(DIAS[rs.dia_semana]) + " a las " + esc(rs.hora) + " h</b> (hora de Madrid)");
      if (um && um.fecha) h.push("Última actualización manual: <b>" + esc(new Date(um.fecha).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })) + " h</b>");
      el.innerHTML = h.join("<br>");
    });
  }
  function marcar(sel, b) { document.querySelectorAll(sel + " button").forEach((x) => x.classList.toggle("on", x === b)); }
  /* Banderas en SVG (los emojis de bandera no se ven en Windows) */
  const BANDERAS = {
    US: '<rect width="24" height="16" fill="#b22234"/><g fill="#fff"><rect y="1.23" width="24" height="1.23"/><rect y="3.69" width="24" height="1.23"/><rect y="6.15" width="24" height="1.23"/><rect y="8.62" width="24" height="1.23"/><rect y="11.08" width="24" height="1.23"/><rect y="13.54" width="24" height="1.23"/></g><rect width="10" height="8.62" fill="#3c3b6e"/><g fill="#fff"><circle cx="2" cy="1.8" r=".55"/><circle cx="5" cy="1.8" r=".55"/><circle cx="8" cy="1.8" r=".55"/><circle cx="3.5" cy="4.3" r=".55"/><circle cx="6.5" cy="4.3" r=".55"/><circle cx="2" cy="6.8" r=".55"/><circle cx="5" cy="6.8" r=".55"/><circle cx="8" cy="6.8" r=".55"/></g>',
    EU: '<rect width="24" height="16" fill="#003399"/><g fill="#ffcc00">' + Array.from({ length: 12 }, (_, k) => { const a = k * Math.PI / 6; return '<circle cx="' + (12 + 5 * Math.sin(a)).toFixed(2) + '" cy="' + (8 - 5 * Math.cos(a)).toFixed(2) + '" r=".75"/>'; }).join("") + "</g>",
    ES: '<rect width="24" height="16" fill="#aa151b"/><rect y="4" width="24" height="8" fill="#f1bf00"/>',
    DE: '<rect width="24" height="5.34" fill="#000"/><rect y="5.33" width="24" height="5.34" fill="#dd0000"/><rect y="10.66" width="24" height="5.34" fill="#ffce00"/>',
    JP: '<rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="4.8" fill="#bc002d"/>',
    HK: '<rect width="24" height="16" fill="#de2910"/><g fill="#fff">' + Array.from({ length: 5 }, (_, k) => '<ellipse cx="12" cy="5.2" rx="1.25" ry="2.8" transform="rotate(' + k * 72 + ' 12 8)"/>').join("") + "</g>",
    FR: '<rect width="24" height="16" fill="#fff"/><rect width="8" height="16" fill="#002395"/><rect x="16" width="8" height="16" fill="#ed2939"/>',
    GB: '<rect width="24" height="16" fill="#012169"/><path d="M0 0L24 16M24 0L0 16" stroke="#fff" stroke-width="3"/><path d="M0 0L24 16M24 0L0 16" stroke="#c8102e" stroke-width="1"/><path d="M12 0V16M0 8H24" stroke="#fff" stroke-width="5"/><path d="M12 0V16M0 8H24" stroke="#c8102e" stroke-width="3"/>'
  };
  const NOMBRE_PAIS = { US: "Estados Unidos", EU: "Zona euro", ES: "España", DE: "Alemania", JP: "Japón", HK: "Hong Kong", FR: "Francia", GB: "Reino Unido" };
  function bandera(p) {
    if (!BANDERAS[p]) return '<span class="pais">' + esc(p) + "</span>";
    const n = NOMBRE_PAIS[p] || p;
    return '<svg class="bandera" viewBox="0 0 24 16" role="img" aria-label="' + esc(n) + '"><title>' + esc(n) + "</title>" + BANDERAS[p] + "</svg>";
  }
  /* ---------- Comprobación automática de datos ---------- */
  function nombreDe(id) {
    const i = UNI && UNI.indices.find((x) => x.id === id || x.id + "_fut" === id);
    if (i) return i.nombre + (id.endsWith("_fut") ? " (futuro)" : "");
    const e = DB && DB.empresas[id]; return e ? e.nombre : id;
  }
  async function pintarComprobacion() {
    const v = await cargarVer, el = $("#comprobacion"); if (!el) return;
    if (!v) { el.hidden = true; return; }
    const lista = Object.entries(v.avisos || {}), n = lista.reduce((a, [, x]) => a + x.length, 0);
    const cuando = new Date(v.fecha).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
    el.hidden = false;
    el.className = "comprobacion " + (n ? "hay" : "ok");
    el.innerHTML = n
      ? "<details><summary>⚠ Comprobación automática (" + esc(cuando) + "): <b>" + n + (n === 1 ? " aviso" : " avisos") + "</b> en " + lista.length + (lista.length === 1 ? " valor" : " valores") + ". El resto cuadra con Yahoo.</summary><ul>" +
        lista.map(([id, xs]) => '<li><a href="' + (DB && DB.empresas[id] ? "#/empresa/" + esc(id) : "#/") + '">' + esc(nombreDe(id)) + "</a>: " + xs.map(esc).join(" ") + "</li>").join("") + "</ul></details>"
      : "✓ Comprobación automática (" + esc(cuando) + "): las " + v.comprobados.series + " series de precios y las " + v.comprobados.fichas + " fichas cuadran con Yahoo.";
  }
  function avisosDe(id) { return cargarVer.then((v) => (v && v.avisos && [].concat(v.avisos[id] || [], v.avisos[id + "_ls"] || [])) || []); }

  function pintarIndices() {
    const cont = $("#indices");
    cont.innerHTML = UNI.indices.map((i, n) => '<article class="indice g-tarjeta" id="g-' + n + '"></article>').join("");
    cont.onclick = (ev) => { const b = ev.target.closest("[data-mapa-ind]"); if (b) abrirMapa(b.dataset.mapaInd, true); };
    pintarMapaChips();
    tarjetas = UNI.indices.map((i, n) => {
      const fut = modoAct === "futuro" && i.futuro;
      const etiqueta = bandera(i.pais) + " " + esc(i.nombre) + (fut ? ' <span class="fut">futuro</span>' : "");
      const idS = fut ? i.id + "_fut" : i.id;
      const g = Grafico.tarjeta($("#g-" + n), { id: idS, etiqueta, rango: rangoAct, bolsa: i.bolsa, futuro: !!fut, oficial: fut ? (i.oficial_fut || i.oficial) : i.oficial });
      Promise.all([g, avisosDe(idS)]).then(([, xs]) => { if (xs.length) $("#g-" + n).insertAdjacentHTML("beforeend", '<p class="aviso-dato peq">⚠ ' + xs.map(esc).join(" ") + "</p>"); }).catch(() => {});
      if (MAPAS[i.id]) g.then(() => { const el = $("#g-" + n); if (el && !el.querySelector(".g-mapa")) el.insertAdjacentHTML("beforeend", '<button class="g-mapa" data-mapa-ind="' + esc(i.id) + '">▦ Mapa de calor de sus acciones</button>'); }).catch(() => {});
      return g;
    });
  }
  /* ---------- Mapa de calor de cada índice (datos propios: scripts/mapas.py, cada 5 min) ---------- */
  const MAPAS = { sp500: 1, nasdaq100: 1, eurostoxx50: 1, ibex35: 1, dax: 1, nikkei225: 1, hangseng: 1 };
  let mapaAct = null, MAPAD = null, mapaHora = 0;
  function datosMapas() {
    if (MAPAD && Date.now() - mapaHora < 4 * 60 * 1000) return Promise.resolve(MAPAD);
    return window.datosVivo("data/mapas.json").then((d) => { MAPAD = d; mapaHora = Date.now(); return d; });
  }
  function pintarMapaChips() {
    const cont = $("#mc-chips"); if (!cont) return;
    cont.innerHTML = UNI.indices.filter((i) => MAPAS[i.id]).map((i) => '<button data-mapa="' + esc(i.id) + '"' + (mapaAct === i.id ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ">" + bandera(i.pais) + " " + esc(i.nombre) + "</button>").join("");
    cont.onclick = (ev) => { const b = ev.target.closest("[data-mapa]"); if (b) abrirMapa(b.dataset.mapa); };
  }
  // Treemap «squarified» (Bruls et al.): reparte un rectángulo en piezas proporcionales a los valores, lo más cuadradas posible
  function squarify(vals, x, y, w, h) {
    const out = [], tot = vals.reduce((a, b) => a + b, 0); if (!tot || w <= 0 || h <= 0) return vals.map(() => [x, y, 0, 0]);
    const esc_ = (w * h) / tot, areas = vals.map((v) => v * esc_);
    let i = 0;
    while (i < areas.length) {
      const lado = Math.min(w, h); let fila = [areas[i]], j = i + 1, peor = Infinity;
      const ratio = (f) => { const s = f.reduce((a, b) => a + b, 0), mx = Math.max(...f), mn = Math.min(...f); return Math.max((lado * lado * mx) / (s * s), (s * s) / (lado * lado * mn)); };
      peor = ratio(fila);
      while (j < areas.length) { const r = ratio(fila.concat(areas[j])); if (r > peor) break; fila.push(areas[j]); peor = r; j++; }
      const s = fila.reduce((a, b) => a + b, 0);
      if (w >= h) { const ancho = s / h; let yy = y; fila.forEach((a) => { const alto = a / ancho; out.push([x, yy, ancho, alto]); yy += alto; }); x += ancho; w -= ancho; }
      else { const alto = s / w; let xx = x; fila.forEach((a) => { const an = a / alto; out.push([xx, y, an, alto]); xx += an; }); y += alto; h -= alto; }
      i = j;
    }
    return out;
  }
  function colorCambio(c) {
    const t = Math.max(-1, Math.min(1, c / 3)), base = [58, 62, 70], pos = [24, 150, 76], neg = [214, 52, 58];
    const fin = t >= 0 ? pos : neg, k = Math.abs(t) ** 0.8;
    return "rgb(" + base.map((b, n) => Math.round(b + (fin[n] - b) * k)).join(",") + ")";
  }
  let mapaModo = (store.get("mapaModo", "legible") === "real") ? "real" : "legible", mapaZoom = 1;
  function dibujarMapa(cont, emp) {
    // «legible»: superficie según capitalización^0,6 (mismo orden, pero las pequeñas se pueden leer) y lienzo con desplazamiento;
    // «real»: superficie proporcional a la capitalización, como TradingView; con + / − se amplía y se recorre con las barras o arrastrando.
    const caja = cont.clientWidth || 800, movil = caja < 640, ex = mapaModo === "real" ? 1 : 0.6;
    const pesos = emp.map((e) => Math.pow(e[3], ex)), tot = pesos.reduce((a, b) => a + b, 0), minF = Math.min(...pesos) / tot;
    const ratio = movil ? 1.1 : 1.7, baseH = movil ? 520 : 620;
    let area = caja * baseH;
    if (mapaModo === "legible") area = Math.max(area, (1500 / minF) * 1.3);
    area *= mapaZoom * mapaZoom;
    let W = Math.max(caja, Math.sqrt(area * ratio)), H = area / W;
    W = Math.round(W); H = Math.round(Math.max(H, 300));
    const porSector = {};
    emp.forEach((e, n) => { (porSector[e[4]] = porSector[e[4]] || []).push([e, pesos[n]]); });
    const sect = Object.entries(porSector).map(([nom, l]) => [nom, l.sort((a, b) => b[1] - a[1]), l.reduce((a, x) => a + x[1], 0)]).sort((a, b) => b[2] - a[2]);
    const rs = squarify(sect.map((x) => x[2]), 0, 0, W, H);
    let h = '<div class="mc-lienzo" style="width:' + W + "px;height:" + H + 'px">';
    sect.forEach(([nom, lista], k) => {
      const [x, y, w, hh] = rs[k]; if (w < 2 || hh < 2) return;
      const cab = w > 36 && hh > 34 ? 17 : 0;
      h += '<div class="mc-sec" style="left:' + x + "px;top:" + y + "px;width:" + w + "px;height:" + hh + 'px">' + (cab ? '<div class="mc-sec-n" title="' + esc(nom) + '">' + esc(nom) + "</div>" : "");
      const rc = squarify(lista.map((z) => z[1]), 0, cab, w, hh - cab);
      lista.forEach(([e], n) => {
        const [ex_, ey, ew, eh] = rc[n]; if (ew < 1 || eh < 1) return;
        const lado = Math.min(ew, eh), fs = Math.max(9, Math.min(30, Math.min(ew / Math.max(3, e[0].length) * 1.25, Math.sqrt(ew * eh) / 4.2)));
        const logo = e[7] && ew >= 46 && eh >= 62 ? '<img class="lg" alt="" loading="lazy" src="https://s3-symbol-logo.tradingview.com/' + esc(e[7]) + '.svg" style="width:' + Math.round(Math.max(16, Math.min(56, lado * 0.32))) + 'px" onerror="this.remove()">' : "";
        const tk = ew >= 22 && eh >= 13 ? '<span class="t" style="font-size:' + fs.toFixed(0) + 'px">' + esc(e[0]) + "</span>" : "";
        const pc = ew >= 30 && eh >= 26 ? '<span class="c" style="font-size:' + Math.max(8.5, fs * 0.74).toFixed(1) + 'px">' + (e[2] > 0 ? "+" : "") + nf(e[2], 2) + " %</span>" : "";
        const enl = e[5] ? "#/empresa/" + e[5] : "https://www.tradingview.com/symbols/" + String(e[6]).replace(":", "-") + "/";
        h += '<a class="mc-e" href="' + esc(enl) + '"' + (e[5] ? "" : ' target="_blank" rel="noopener"') + ' style="left:' + ex_ + "px;top:" + ey + "px;width:" + ew + "px;height:" + eh + "px;background:" + colorCambio(e[2]) +
          '" title="' + esc(e[1] + " (" + e[0] + ") · " + (e[2] > 0 ? "+" : "") + nf(e[2], 2) + " % · " + nom) + '">' + logo + tk + pc + "</a>";
      });
      h += "</div>";
    });
    cont.innerHTML = h + "</div>";
  }
  function arrastrable(el) {   // arrastrar con el ratón para recorrer el mapa (en móvil ya se desplaza con el dedo)
    let x0 = 0, y0 = 0, sx = 0, sy = 0, abajo = false, movido = false;
    el.onpointerdown = (ev) => { if (ev.pointerType !== "mouse" || ev.button !== 0) return; abajo = true; movido = false; x0 = ev.clientX; y0 = ev.clientY; sx = el.scrollLeft; sy = el.scrollTop; };
    el.onpointermove = (ev) => { if (!abajo) return; const dx = ev.clientX - x0, dy = ev.clientY - y0; if (Math.abs(dx) + Math.abs(dy) > 5) { movido = true; el.classList.add("arrastrando"); } el.scrollLeft = sx - dx; el.scrollTop = sy - dy; };
    const fin = () => { abajo = false; el.classList.remove("arrastrando"); };
    el.onpointerup = fin; el.onpointerleave = fin;
    el.addEventListener("click", (ev) => { if (movido) { ev.preventDefault(); ev.stopPropagation(); movido = false; } }, true);
  }
  function abrirMapa(id, desplazar) {
    const panel = $("#mc-panel"); if (!panel) return;
    if (mapaAct === id && !panel.hidden) { panel.hidden = true; panel.innerHTML = ""; mapaAct = null; pintarMapaChips(); return; }
    mapaAct = id; pintarMapaChips();
    const ind = UNI.indices.find((i) => i.id === id) || {};
    panel.hidden = false;
    panel.innerHTML = '<div class="mc-tit"><b>' + esc(ind.nombre || id) + '</b> · color = variación de hoy · agrupado por sectores. Pulsa una empresa para abrir su ficha.</div><div class="mc-ctl"><div class="g-rangos" id="mc-modo"><button data-m="legible">Todas legibles</button><button data-m="real">Tamaño real</button></div><div class="g-rangos"><button data-z="-1" title="Alejar">−</button><button data-z="0" title="Tamaño inicial">' + "100 %" + '</button><button data-z="1" title="Acercar">+</button></div><span class="meta">Arrastra o usa las barras para recorrerlo.</span></div><div class="mc-mapa" id="mc-mapa"><p class="meta">Cargando…</p></div>' +
      '<div class="mc-leyenda">' + [-3, -2, -1, 0, 1, 2, 3].map((v) => '<span style="background:' + colorCambio(v) + '">' + (v > 0 ? "+" : "") + v + " %</span>").join("") + '</div><p class="meta" id="mc-hora"></p><p class="meta">«Todas legibles»: cuanto más grande la empresa, más grande el recuadro, pero sin ser proporcional, para que se lean también las pequeñas. «Tamaño real»: proporcional a la capitalización, como en TradingView (acerca con + para leer las pequeñas).</p>';
    if (desplazar) setTimeout(() => $("#mapa-calor").scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    datosMapas().then((d) => {
      const x = d && d.indices && d.indices[id], cont = $("#mc-mapa");
      if (!cont || mapaAct !== id) return;
      if (!x || !x.empresas || !x.empresas.length) { cont.innerHTML = '<p class="meta">Aún no hay datos de este índice.</p>'; return; }
      const redibujar = () => {
        dibujarMapa(cont, x.empresas);
        document.querySelectorAll("#mc-modo button").forEach((b) => b.classList.toggle("on", b.dataset.m === mapaModo));
        const z = $('.mc-ctl [data-z="0"]'); if (z) z.textContent = Math.round(mapaZoom * 100) + " %";
      };
      $(".mc-ctl").onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.m) { mapaModo = b.dataset.m; store.set("mapaModo", mapaModo); mapaZoom = 1; }
        if (b.dataset.z) mapaZoom = b.dataset.z === "0" ? 1 : Math.max(1, Math.min(4, mapaZoom * (b.dataset.z === "1" ? 1.5 : 1 / 1.5)));
        redibujar();
      };
      arrastrable(cont); redibujar();
      const hora = new Date(x.hora), min = Math.round((Date.now() - hora) / 60000);
      $("#mc-hora").innerHTML = x.empresas.length + " empresas · datos de las " + esc(hora.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })) + " del " + esc(hora.toLocaleDateString("es-ES", { day: "numeric", month: "short" })) +
        (x.retraso_min ? " (la bolsa los da con " + x.retraso_min + " min de retraso)" : "") + (min > 30 ? ' · <span class="neg">⚠ hace ' + min + " min: fuera del horario de actualización o la actualización va con retraso</span>" : "") +
        ' · Fuente: <a href="' + esc(d.fuente.url) + '" target="_blank" rel="noopener">' + esc(d.fuente.nombre) + "</a>. Se renueva cada 5 min de lunes a viernes de 7:00 a 23:00.";
    }).catch(() => { const c = $("#mc-mapa"); if (c) c.innerHTML = '<p class="meta">No se han podido cargar los datos del mapa.</p>'; });
  }
  let mcRedim = 0;
  window.addEventListener("resize", () => { clearTimeout(mcRedim); mcRedim = setTimeout(() => { const c = $("#mc-mapa"); if (c && mapaAct && MAPAD && MAPAD.indices[mapaAct] && Math.abs((c._w || 0) - c.clientWidth) > 40) { c._w = c.clientWidth; dibujarMapa(c, MAPAD.indices[mapaAct].empresas); } }, 250); });
  function recientes() {
    const r = store.get("recientes", []);
    const el = $("#recientes");
    if (!r.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = "<span>Búsquedas recientes:</span>" + r.map((x) => '<a class="chip" href="#/empresa/' + esc(x.isin) + '">' + esc(x.nombre || x.isin) + "</a>").join("");
  }
  function guardarReciente(isin, nombre) {
    const r = store.get("recientes", []).filter((x) => x.isin !== isin);
    r.unshift({ isin, nombre, t: Date.now() });
    store.set("recientes", r.slice(0, 10));
  }

  /* ---------- Buscador por nombre (índice de FinanceDatabase, se carga al empezar a escribir) ---------- */
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9& ]+/g, " ").replace(/\s+/g, " ").trim();
  let IDX = null, IDXp = null;
  function cargarIndice() {
    if (!IDXp) IDXp = Promise.all([fetch("data/buscador.json").then((r) => r.json()), cargarDatos.catch(() => {})]).then(([j]) => {
      IDX = j.filas.map((f) => ({ n: f[0], isin: f[1], s: f[2], t: f[3], c: f[4], w: norm(f[0]), sym: (f[2] || "").toLowerCase().split(".")[0] }));
      // lo que esté en tu base aparece siempre, aunque el índice se rehaga solo los lunes (fondos recién añadidos, etc.)
      const ya = new Set(IDX.map((x) => x.isin));
      Object.entries((DB && DB.empresas) || {}).forEach(([isin, e]) => { if (!ya.has(isin)) IDX.push({ n: e.nombre, isin, s: e.yahoo || e.ticker || "", t: e.tipo === "fondo" ? "F" : e.tipo === "etf" ? "E" : "A", c: 3, w: norm(e.nombre), sym: String(e.yahoo || e.ticker || "").toLowerCase().split(".")[0] }); });
      IDX.fuente = j.fuente; return IDX;
    }).catch(() => (IDX = []));
    return IDXp;
  }
  function buscarNombre(q) {
    const nq = norm(q); if (!nq || !IDX) return [];
    const toks = nq.split(" "), qi = q.trim().toUpperCase(), base = (DB && DB.empresas) || {};
    const res = [];
    for (const x of IDX) {
      let sc = 0;
      if (x.isin === qi) sc = 1000;
      else if (qi.length >= 3 && x.isin.startsWith(qi)) sc = 300;
      if (x.sym && x.sym === nq) sc = Math.max(sc, nq.length <= 2 ? 200 : 400);
      else if (nq.length >= 2 && toks.length === 1 && x.sym.startsWith(nq)) sc = Math.max(sc, 120);
      const palabras = " " + x.w;
      if (toks.every((t) => palabras.includes(" " + t))) sc = Math.max(sc, x.w.startsWith(toks[0]) ? 250 : 180);
      else if (nq.length >= 3 && x.w.includes(nq)) sc = Math.max(sc, 60);
      if (!sc) continue;
      sc += x.c * 12 + (base[x.isin] ? 80 : 0) + (x.t === "A" ? 4 : 0) + (x.isin.startsWith("US") ? 0 : 3);   // a igualdad, la acción local antes que el ADR estadounidense
      // certificados y réplicas (CDR, ADR, BDR, «yield shares»…) por detrás de la empresa original
      if (/\b(cdr|adr|bdr|gdr|depositary|yield shares|cedear)\b/.test(x.w)) sc -= 150;
      res.push([sc, x]);
    }
    const vistos = new Set(), out = [];
    for (const [, x] of res.sort((a, b) => b[0] - a[0])) {
      const k = x.w.replace(/\b(s a|sa|inc|plc|ag|se|nv|spa|corp|corporation|ltd|limited|co)\b/g, "").trim();
      if (vistos.has(k)) continue;   // mismo nombre con otro ISIN (cotizaciones en otros países): se queda la mejor
      vistos.add(k); out.push(x);
      if (out.length === 10) break;
    }
    return out;
  }
  const TIPO_TXT = { A: "Acción", E: "ETF", F: "Fondo" };
  let selSug = -1, sugs = [];
  function pintarSugerencias(lista, q) {
    const ul = $("#sugerencias"), inp = $("#q");
    sugs = lista; selSug = -1;
    if (!q || q.trim().length < 2) { ul.hidden = true; inp.setAttribute("aria-expanded", "false"); return; }
    const base = (DB && DB.empresas) || {};
    ul.innerHTML = lista.length ? lista.map((x, i) => '<li role="option" id="sug-' + i + '" data-i="' + i + '"><span class="s-nom">' + esc(x.n) + (base[x.isin] ? ' <span class="s-base">en tu base</span>' : "") +
      '</span><span class="s-meta">' + esc(TIPO_TXT[x.t] || "") + " · " + esc(x.s || "") + " · " + esc(x.isin) + "</span></li>").join("") +
      '<li class="s-pie">Índice: <a href="' + esc((IDX && IDX.fuente && IDX.fuente.url) || "#") + '" target="_blank" rel="noopener">FinanceDatabase ↗</a> · ¿No sale? Pega su ISIN.</li>'
      : (/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(q.trim().toUpperCase()) && isinValido(q.trim().toUpperCase())
        ? '<li data-isin="' + esc(q.trim().toUpperCase()) + '"><span class="s-nom">Abrir la ficha del ISIN ' + esc(q.trim().toUpperCase()) + '</span><span class="s-meta">No está en la lista de nombres (los fondos de inversión casi nunca lo están). Desde su ficha puedes guardarlo en tu base.</span></li>'
        : '<li class="s-pie">Sin coincidencias. Prueba con otra palabra del nombre o pega el ISIN (los fondos de inversión solo se encuentran por ISIN).</li>');
    ul.hidden = false; inp.setAttribute("aria-expanded", "true");
  }
  function marcarSug(i) {
    const lis = $("#sugerencias").querySelectorAll("li[data-i]");
    lis.forEach((li, k) => li.classList.toggle("on", k === i));
    selSug = i; $("#q").setAttribute("aria-activedescendant", i >= 0 ? "sug-" + i : "");
  }
  function irA(isin) { $("#sugerencias").hidden = true; $("#q").value = ""; location.hash = "#/empresa/" + isin; }
  let tBus = null;
  $("#q").addEventListener("input", (ev) => {
    const q = ev.target.value; $("#q-error").hidden = true;
    clearTimeout(tBus);
    tBus = setTimeout(() => cargarIndice().then(() => pintarSugerencias(buscarNombre(q), q)), IDX ? 60 : 0);
  });
  $("#q").addEventListener("focus", () => { cargarIndice(); if ($("#q").value.trim().length >= 2 && sugs.length) $("#sugerencias").hidden = false; });
  $("#q").addEventListener("keydown", (ev) => {
    const n = $("#sugerencias").querySelectorAll("li[data-i]").length;
    if (ev.key === "ArrowDown" && n) { ev.preventDefault(); marcarSug((selSug + 1) % n); }
    else if (ev.key === "ArrowUp" && n) { ev.preventDefault(); marcarSug((selSug - 1 + n) % n); }
    else if (ev.key === "Escape") { $("#sugerencias").hidden = true; }
  });
  $("#sugerencias").addEventListener("mousedown", (ev) => { const li = ev.target.closest("li[data-i],li[data-isin]"); if (li) { ev.preventDefault(); irA(li.dataset.isin || sugs[+li.dataset.i].isin); } });
  document.addEventListener("click", (ev) => { if (!ev.target.closest(".q-caja")) $("#sugerencias").hidden = true; });
  $("#buscador").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#q").value.trim(), isin = q.toUpperCase().replace(/\s+/g, "");
    const err = $("#q-error");
    if (selSug >= 0 && sugs[selSug]) return irA(sugs[selSug].isin);
    if (isinValido(isin)) { err.hidden = true; return irA(isin); }
    await cargarIndice();
    const r = buscarNombre(q);
    if (r.length === 1 || (r.length && norm(r[0].n).startsWith(norm(q)) && q.length >= 3)) return irA(r[0].isin);
    if (r.length) { pintarSugerencias(r, q); return; }
    err.textContent = /^[A-Z]{2}[A-Z0-9]{10}$/.test(isin) ? "Ese ISIN no es válido. Revisa que tenga 12 caracteres y que esté bien copiado." : "No encuentro ninguna empresa con ese nombre. Prueba con otra palabra o pega el ISIN.";
    err.hidden = false;
  });

  /* ---------- Finnhub ---------- */
  const fh = (ruta) => fetch("https://finnhub.io/api/v1/" + ruta + (ruta.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(C.finnhubKey)).then((r) => r.json());
  const sufijoTV = { MC: "BME", PA: "EURONEXT", AS: "EURONEXT", BR: "EURONEXT", LS: "EURONEXT", L: "LSE", DE: "XETR", F: "FWB", MI: "MIL", SW: "SIX", HK: "HKEX", T: "TSE", TO: "TSX", ST: "OMXSTO", CO: "OMXCOP", HE: "OMXHEX", OL: "OSL", VI: "VIE", AX: "ASX" };
  const sufijoPais = { ES: "MC", FR: "PA", NL: "AS", BE: "BR", PT: "LS", GB: "L", DE: "DE", IT: "MI", CH: "SW", HK: "HK", JP: "T", CA: "TO", SE: "ST", DK: "CO", FI: "HE", NO: "OL", AT: "VI", AU: "AX", IE: "L" };
  function tvDesdeSimbolo(sym) { const p = sym.split("."); return p.length > 1 && sufijoTV[p[1]] ? sufijoTV[p[1]] + ":" + p[0] : sym; }
  function sectorDesdeIndustria(ind) {
    const t = (ind || "").toLowerCase();
    for (const [clave, sec] of SECT.mapa_finnhub) if (t.includes(clave)) return sec;
    return "general";
  }
  async function buscarFinnhub(isin) {
    const r = await fh("search?q=" + isin);
    if (r && r.error) throw new Error(r.error);
    const res = (r && r.result) || [];
    if (!res.length) return null;
    const pais = isin.slice(0, 2);
    const suf = sufijoPais[pais];
    return res.find((x) => pais === "US" ? !x.symbol.includes(".") : suf && x.symbol.endsWith("." + suf)) || res.find((x) => !x.symbol.includes(".")) || res[0];
  }
  async function empresaFinnhub(isin, sym) {
    const [perfil, cot, met, rec] = await Promise.all([
      fh("stock/profile2?symbol=" + encodeURIComponent(sym)).catch(() => ({})),
      fh("quote?symbol=" + encodeURIComponent(sym)).catch(() => ({})),
      fh("stock/metric?symbol=" + encodeURIComponent(sym) + "&metric=all"),
      fh("stock/recommendation?symbol=" + encodeURIComponent(sym)).catch(() => [])
    ]);
    if (met && met.error) throw new Error(met.error);
    const m = (met && met.metric) || {};
    const hoy = new Date().toISOString();
    const f = { fh: { nombre: "Finnhub · ratios y datos financieros", url: "https://finnhub.io/api/v1/stock/metric?symbol=" + sym + "&metric=all", fecha: hoy, vivo: true } };
    const ratios = {
      cap_bursatil: m.marketCapitalization, ev: m.enterpriseValue, per_ttm: m.peTTM, per_fwd: m.forwardPE, peg: m.pegTTM, ev_ebitda: m.evEbitdaTTM,
      ev_ventas: m.evRevenueTTM, p_ventas: m.psTTM, p_vc: m.pbQuarterly ?? m.pbAnnual, deuda_ebitda: null, deuda_patrimonio: m["totalDebt/totalEquityQuarterly"],
      liquidez: m.currentRatioQuarterly, margen_bruto: m.grossMarginTTM, margen_operativo: m.operatingMarginTTM, margen_ebitda: null, margen_neto: m.netProfitMarginTTM,
      margen_fcf: null, roe: m.roeTTM, roic: m.roiTTM, rent_dividendo: m.currentDividendYieldTTM, payout: m.payoutRatioTTM, beta: m.beta, var_52s: m["52WeekPriceReturnDaily"]
    };
    let analistas = null;
    if (Array.isArray(rec) && rec.length) {
      const u = rec[0];
      analistas = { recs: u, periodo: u.period, fuente: "fhr" };
      f.fhr = { nombre: "Finnhub · recomendaciones de analistas", url: "https://finnhub.io/api/v1/stock/recommendation?symbol=" + sym, fecha: hoy, vivo: true };
    }
    f.tv = { nombre: "TradingView · gráfico de la cotización", url: "https://www.tradingview.com/symbols/" + tvDesdeSimbolo(sym).replace(":", "-") + "/", fecha: null };
    return {
      origen: "finnhub", isin, nombre: perfil.name || sym, ticker: sym, bolsa: perfil.exchange || "", tv: tvDesdeSimbolo(sym), pais: perfil.country || isin.slice(0, 2),
      divisa: perfil.currency || "", sector: sectorDesdeIndustria(perfil.finnhubIndustry), industria: perfil.finnhubIndustry || "", web: perfil.weburl,
      descripcion: "", precio: cot && cot.c ? { v: cot.c, cambio: cot.d, cambio_pct: cot.dp, fecha: cot.t ? new Date(cot.t * 1000).toISOString() : hoy, fuente: "fhq" } : null,
      ratios, fuenteRatios: "fh", analistas, notas: ["Ratios calculados por Finnhub, que usa su propio método: pueden diferir algo de Yahoo o Investing. Si la guardas en tu base, pasan a ser los de la tabla «Statistics» de Yahoo Finance, renovados cada día."], fuentes: Object.assign(f, { fhq: { nombre: "Finnhub · cotización", url: "https://finnhub.io/api/v1/quote?symbol=" + sym, fecha: hoy, vivo: true } }),
      hist: (met && met.series && met.series.annual) || null
    };
  }

  /* ---------- Ficha de empresa ---------- */
  async function empresa(isin) {
    const cont = $("#empresa");
    cont.innerHTML = '<p class="cargando">Cargando ' + esc(isin) + "…</p>";
    await cargarDatos; await cargarFX;
    if (!isinValido(isin)) { cont.innerHTML = '<a class="volver" href="#/">← Volver</a><h1 class="tit">ISIN no válido</h1><p class="intro">Revisa el código: ' + esc(isin) + "</p>"; return; }
    const base = DB.empresas[isin];
    if (base) {
      let e = Object.assign({ origen: "base", isin, fuenteRatios: base.precio && base.precio.fuente }, base);
      e.fuentes = Object.assign({}, base.fuentes);
      // Fichas revisadas: ratios del día de la tabla «Statistics» de Yahoo; si Yahoo no da uno, se mantiene el de la revisión con su propia fuente
      const ry = RY[isin];
      if (ry && !base.automatica) {
        const viejaFuente = Object.keys(base.fuentes || {})[0];
        e.fuenteDe = {};
        e.ratios = Object.assign({}, base.ratios);
        Object.keys(ry.ratios).forEach((k) => { if (ry.ratios[k] != null) e.ratios[k] = ry.ratios[k]; else if (e.ratios[k] != null) e.fuenteDe[k] = viejaFuente; });
        Object.keys(e.ratios).forEach((k) => { if (!(k in ry.ratios) && e.ratios[k] != null) e.fuenteDe[k] = viejaFuente; });
        e.fuentes.yf = ry.fuente; e.fuenteRatios = "yf"; e.calculados = ry.calculados; e.control_per = ry.control_per;
        if (ry.negociacion) e.negociacion = ry.negociacion;
      } else if (base.automatica) e.fuenteRatios = "yf";
      try {
        const d = await Grafico.cargar(isin);
        e.precio = { v: d.ultimo_original, v_eur: d.ultimo, moneda: d.moneda_original, fecha: d.actualizado, fuente: "yfp", cambio_pct: d.cierre_anterior ? (d.ultimo / d.cierre_anterior - 1) * 100 : null };
        e.fuentes.yfp = { nombre: "Yahoo Finance · cotización (cada 5 min en horario de mercado)", url: d.url, fecha: d.actualizado, vivo: true };
      } catch (err) { /* sin precio actualizado: se usa el de la ficha */ }
      guardarReciente(isin, e.nombre);
      return pintar(e);
    }
    try {
      const r = await buscarFinnhub(isin);
      if (!r) { cont.innerHTML = '<a class="volver" href="#/">← Volver</a><h1 class="tit">No encontrada</h1><p class="intro">No he encontrado ninguna empresa con el ISIN ' + esc(isin) + ".</p>" + botonesGitHub(isin, isin, "anadir"); return; }
      guardarReciente(isin, r.description);
      const esUS = isin.startsWith("US") || !r.symbol.includes(".");
      if (esUS) {
        try { return pintar(await empresaFinnhub(isin, r.symbol)); }
        catch (e) { /* si los ratios no están disponibles, se muestra la ficha básica */ }
      }
      pintarBasica(isin, r);
    } catch (e) {
      const red = /fetch|network|load failed/i.test(String(e.message || e));
      cont.innerHTML = '<a class="volver" href="#/">← Volver</a><h1 class="tit">No se pudo consultar</h1><p class="intro">' +
        (red ? "Tu conexión no llega ahora a Finnhub, el servicio que identifica los ISIN que aún no están en tu base. Suele ser un bloqueo de tu operador (por ejemplo, los de LaLiga en días de partido), no un fallo de la web: con datos del móvil o más tarde debería funcionar."
             : "Finnhub no respondió (" + esc(e.message || e) + "). Prueba de nuevo en un momento.") + "</p>" +
        '<p>Mientras tanto, puedes pedir que GitHub cree su ficha (allí no hay bloqueo): ' + '<a class="btn" href="' + esc(urlPeticion(isin, isin)) + '" target="_blank" rel="noopener">Añadir ' + esc(isin) + ' a mi base</a></p><p class="meta">Se abrirá GitHub con la petición escrita: pulsa «Create». En unos minutos tendrás la ficha completa, con su tesis en menos de una hora.</p>';
    }
  }

  function urlPeticion(isin, nombre) {
    return "https://github.com/" + (C.repo || "") + "/issues/new?title=" + encodeURIComponent("Añadir a mi base: " + nombre + " (" + isin + ")") +
      "&body=" + encodeURIComponent("Por favor, añade a la base la empresa " + nombre + " con ISIN " + isin + ".");
  }
  function botonGuardar(isin, nombre) {
    return '<a class="btn" href="' + urlPeticion(isin, nombre) + '" target="_blank" rel="noopener">Guardar en mi base</a>';
  }
  /* ---------- Tesis alcista y bajista (las escribe Claude con fuentes; data/tesis.json) ---------- */
  function tesisHTML(e) {
    const t = TES[e.isin];
    const pedir = "https://github.com/" + (C.repo || "") + "/issues/new?title=" + encodeURIComponent("Tesis: " + e.nombre + " (" + e.isin + ")") +
      "&body=" + encodeURIComponent("Por favor, escribe (o actualiza) la tesis alcista y bajista de " + e.nombre + " con ISIN " + e.isin + ".");
    const btn = (txt) => '<a class="btn sec btn-tesis" href="' + esc(pedir) + '" target="_blank" rel="noopener">' + txt + "</a>";
    let h = '<section class="grupo tesis"><h2>Tesis alcista y bajista</h2>';
    if (!t) return h + (e.origen === "base"
      ? '<p class="meta">La tesis de este activo se está preparando: Claude la escribe con fuentes en menos de una hora desde que entra en tu base (revisa cada hora de 8:00 a 23:00).</p></section>'
      : '<p class="meta">Aún no hay tesis para este activo. ' + btn("Pedir tesis") + " Se abrirá GitHub con la petición escrita: pulsa «Create». Se añadirá a tu base y Claude escribirá su tesis en menos de una hora.</p></section>");
    const lado = (cls, tit, lista) => '<details class="tesis-lado ' + cls + '"><summary><span class="tesis-ico">' + (cls === "alc" ? "▲" : "▼") + "</span>" + tit + ' <span class="meta">(' + lista.length + " argumentos)</span></summary><ol>" +
      lista.map((x) => "<li><b>" + esc(x.titulo) + "</b><p>" + esc(x.texto) + "</p>" + (x.fuentes || []).filter((f) => /^https:\/\//.test(f.url || "")).map((f) => '<a class="tesis-fuente" href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.nombre) + " ↗</a>").join(" ") + "</li>").join("") + "</ol></details>";
    if (t.resumen) h += '<p class="tesis-res">' + esc(t.resumen) + "</p>";
    h += lado("alc", "Tesis alcista", t.alcista || []) + lado("baj", "Tesis bajista", t.bajista || []);
    if (t.vigilar && t.vigilar.length) h += '<details class="tesis-lado vig"><summary><span class="tesis-ico">◎</span>Qué vigilar para saber quién tiene razón</summary><ul>' + t.vigilar.map((v) => "<li>" + esc(v) + "</li>").join("") + "</ul></details>";
    h += '<p class="meta">Escrita por Claude el ' + esc(fechaES(t.fecha)) + " con los datos de esta ficha y las fuentes enlazadas. Es un análisis de argumentos a favor y en contra, no una recomendación de compra o venta ni asesoramiento personalizado. " + btn("Pedir que la actualice") + "</p></section>";
    return h;
  }
  function urlPeticion(isin, nombre, modo) {
    const t = (modo === "actualizar" ? "Actualizar: " : "Añadir a mi base: ") + nombre + " (" + isin + ")";
    const b = (modo === "actualizar" ? "Por favor, actualiza la ficha de " : "Por favor, añade a la base la empresa ") + nombre + " con ISIN " + isin + ".";
    return "https://github.com/" + (C.repo || "") + "/issues/new?title=" + encodeURIComponent(t) + "&body=" + encodeURIComponent(b);
  }
  function botonesGitHub(isin, nombre, modo) {
    if (modo === "vivo") return '<div class="acciones"><a class="btn sec" href="#/">Volver a mercados</a></div>';
    const repo = C.repo || "";
    const t = modo === "actualizar" ? "Actualizar: " + nombre + " (" + isin + ")" : "Añadir a mi base: " + nombre + " (" + isin + ")";
    const b = (modo === "actualizar" ? "Por favor, actualiza la ficha de " : "Por favor, añade a la base la empresa ") + nombre + " con ISIN " + isin + ".";
    const url = "https://github.com/" + repo + "/issues/new?title=" + encodeURIComponent(t) + "&body=" + encodeURIComponent(b) + "&labels=" + encodeURIComponent(modo === "actualizar" ? "actualizar" : "añadir");
    return '<div class="acciones"><a class="btn" href="' + url + '" target="_blank" rel="noopener">' + (modo === "actualizar" ? "Pedir actualización" : "Guardar en mi base") + '</a><a class="btn sec" href="#/">Volver a mercados</a></div>';
  }

  function pintarBasica(isin, r) {
    const tv = tvDesdeSimbolo(r.symbol);
    $("#empresa").innerHTML = '<a class="volver" href="#/">← Volver</a><h1 class="tit">' + esc(r.description) + "</h1>" +
      '<p class="e-meta"><span>ISIN <b>' + esc(isin) + "</b></span><span>Ticker <b>" + esc(r.symbol) + "</b></span></p>" +
      '<div class="notas"><p><b>Ficha pendiente.</b> Esta empresa todavía no está en tu base y el plan gratuito de Finnhub no da ratios de empresas fuera de EE. UU. Pulsa «Guardar en mi base» en el recuadro del gráfico: en unos 3 minutos se crea su ficha con gráfico y ratios de Yahoo Finance.</p></div>' +
      '<div class="grafico-empresa g-tarjeta" id="tv-emp"></div>' + enlaceTV(tv, isin) + botonesGitHub(isin, r.description, "vivo") +
      '<div class="fuentes"><h2>Fuentes</h2><ul><li><a href="https://finnhub.io/" rel="noopener" target="_blank">Finnhub</a>: identificación por ISIN, consultado el ' + esc(ahoraES()) + '.</li><li><a href="https://www.tradingview.com/symbols/' + esc(tv.replace(":", "-")) + '/" rel="noopener" target="_blank">TradingView</a>: gráfico en vivo.</li></ul></div>';
    $("#tv-emp").innerHTML = '<div class="g-sin"><p>Esta empresa aún no está en tu base. Al guardarla, en unos 3 minutos tendrás aquí su gráfico en euros y en LS Exchange, y sus ratios pasarán a ser los de Yahoo Finance (renovados cada día), con el desglose de analistas y su agenda de resultados. Recarga la página pasado ese tiempo.</p>' + botonGuardar(isin, r.description) + '<p class="meta">Se abrirá GitHub con la petición ya escrita: solo tienes que pulsar «Create» (o «Submit new issue»).</p></div>';
  }

  function enlaceTV(tv, isin) {
    return '<p class="meta">Análisis técnico avanzado: <a href="https://www.tradingview.com/symbols/' + esc(String(tv).replace(":", "-")) + '/" target="_blank" rel="noopener">abrir en TradingView ↗</a>' +
      (isin ? ' · Cotejar múltiplos: <a href="https://es.investing.com/search/?q=' + esc(isin) + '" target="_blank" rel="noopener">ver en Investing ↗</a>' : "") + "</p>";
  }
  function simbolosCfg(nombre, tv) {
    return { symbols: [[nombre, tv + "|12M"]], chartOnly: false, width: "100%", height: "100%", autosize: true, showVolume: false, hideDateRanges: false, scalePosition: "right", scaleMode: "Normal", chartType: "area", dateRanges: ["1d|1", "1m|30", "3m|60", "12m|1D", "60m|1W", "all|1M"] };
  }

  function fmtRatio(k, v) {
    if (v == null || v === "" || isNaN(v)) return null;
    const u = (RATIOS.ratios[k] || {}).unidad;
    if (u === "%") return nf(v, 1) + " %";
    if (u === "x") return nf(v, 1) + "x";
    return nf(v, 2);
  }
  const masEsMejor = { margen_bruto: 1, margen_operativo: 1, margen_ebitda: 1, margen_neto: 1, margen_fcf: 1, roe: 1, roic: 1, liquidez: 1 };
  const menosEsMejor = { per_ttm: 1, per_fwd: 1, peg: 1, ev_ebitda: 1, ev_ventas: 1, p_ventas: 1, p_vc: 1, deuda_ebitda: 1, deuda_patrimonio: 1 };
  /* ---------- Comparación con su industria (Damodaran, por región) ---------- */
  const REG_ES = { us: "EE. UU.", europa: "Europa", japon: "Japón", resto: "Australia, N. Zelanda y Canadá", emergentes: "emergentes", china: "China", india: "India", global: "todo el mundo" };
  const FINANCIERAS = /bank|insurance|reinsurance|financial svcs|brokerage|investments & asset|r\.e\.i\.t|reits/i;
  const NO_FIN = { ev_ebitda: 1, ev_ventas: 1, deuda_ebitda: 1, deuda_patrimonio: 1, margen_bruto: 1, margen_ebitda: 1, margen_operativo: 1 };
  const LIMITES = { per_ttm: [0, 150], per_fwd: [0, 150], peg: [0, 15], ev_ebitda: [0, 80], ev_ventas: [0, 40], p_ventas: [0, 40], p_vc: [0, 40], deuda_ebitda: [0, 15],
    deuda_patrimonio: [0, 15], roe: [-60, 80], roic: [-60, 80], margen_bruto: [-50, 100], margen_operativo: [-50, 80], margen_ebitda: [-50, 90], margen_neto: [-50, 70], rent_dividendo: [0, 20], payout: [0, 200] };
  const PUNTOS = { margen_bruto: 1, margen_operativo: 1, margen_ebitda: 1, margen_neto: 1, margen_fcf: 1, roe: 1, roic: 1, rent_dividendo: 1, payout: 1 };
  const CICLICOS = /semiconductor|computers\/peripherals|oil\/gas|oilfield|coal|steel|metals & mining|precious metals|chemical \(basic\)|auto & truck|auto parts|rubber|shipbuilding|air transport|trucking|homebuilding|paper|building materials|construction supplies|machinery/i;
  function sectorDam(e) {
    if (!DAM || !DMAP || !e || e.tipo) return null;
    const m = DMAP.isin[e.isin]; if (!m) return null;
    const ind = DMAP.industrias[m[0]], reg = DMAP.regiones[m[1]];
    const d = (DAM.regiones[reg] || {})[ind]; if (!d) return null;
    return { ind, reg, d, g: (DAM.regiones.global || {})[ind] || {}, fin: FINANCIERAS.test(ind), nombre: IND_ES[ind] || ind };
  }
  function refSector(S, k) {
    if (!S || (S.fin && NO_FIN[k])) return null;
    const v = S.d[k], L = LIMITES[k];
    if (v == null || !L) return null;
    // si el ROE agregado del sector es ~0 o negativo, su patrimonio está deformado (recompras, pérdidas): P/VC y ROE no sirven
    if ((k === "p_vc" || k === "roe") && S.d.roe != null && S.d.roe < 2) return { raro: true, v };
    return v < L[0] || v > L[1] ? { raro: true, v } : { v };
  }
  function fmtRef(k, v) { const t = fmtRatio(k, v); return t || nf(v, 2); }
  function veredictoSector(k, v, S) {
    const r = refSector(S, k); if (!r || v == null) return "";
    if (r.raro) return '<span class="veredicto neutro">El dato de su sector no es representativo (' + esc(fmtRef(k, r.v)) + ")</span>";
    const val = { per_ttm: 1, per_fwd: 1, peg: 1, ev_ebitda: 1, ev_ventas: 1, p_ventas: 1, p_vc: 1 }[k];
    if (val && v <= 0) return '<span class="veredicto neutro">Con pérdidas o negativo: no se puede comparar con su sector</span>';
    if (!r.v) return "";
    if (PUNTOS[k]) {   // márgenes, rentabilidades y dividendo: diferencia en puntos (un % relativo engaña si el sector está cerca de cero)
      const dp = v - r.v, ap = Math.abs(dp), umbral = Math.max(k === "rent_dividendo" ? 0.5 : 2, Math.abs(r.v) * 0.15), pts = nf(ap, 1) + " puntos";
      if (ap < umbral) return '<span class="veredicto neutro">En línea con su sector (' + (dp >= 0 ? "+" : "−") + pts + ")</span>";
      if (k === "rent_dividendo" || k === "payout") return '<span class="veredicto neutro">' + (dp > 0 ? "Por encima de su sector (+" : "Por debajo de su sector (−") + pts + ")</span>";
      return '<span class="veredicto ' + (dp > 0 ? "bien" : "mal") + '">' + (dp > 0 ? "Mejor que su sector (+" : "Peor que su sector (−") + pts + ")</span>";
    }
    const dif = (v / r.v - 1) * 100, abs = Math.abs(dif), pct = nf(abs, 0) + " %";
    if (abs < 15) return '<span class="veredicto neutro">En línea con su sector (' + (dif >= 0 ? "+" : "−") + pct + ")</span>";
    let txt, cls;
    if (val) { cls = dif < 0 ? "bien" : "mal"; txt = dif < 0 ? "Un " + pct + " más barata que su sector" : "Un " + pct + " más cara que su sector"; }
    else if (k === "deuda_ebitda" || k === "deuda_patrimonio") { cls = dif < 0 ? "bien" : "mal"; txt = dif < 0 ? "Menos endeudada que su sector (−" + pct + ")" : "Más endeudada que su sector (+" + pct + ")"; }
    else if (masEsMejor[k]) { cls = dif > 0 ? "bien" : "mal"; txt = dif > 0 ? "Mejor que su sector (+" + pct + ")" : "Peor que su sector (−" + pct + ")"; }
    else { cls = "neutro"; txt = (dif > 0 ? "Por encima de su sector (+" : "Por debajo de su sector (−") + pct + ")"; }
    return '<span class="veredicto ' + cls + '">' + txt + "</span>";
  }
  function barraSector(k, v, S) {
    const r = refSector(S, k); if (!r || r.raro || v == null) return "";
    const lo = Math.min(0, v, r.v), hi = Math.max(v, r.v) * 1.35 || 1, p = (x) => ((x - lo) / (hi - lo)) * 100;
    const g = S.g[k], gl = g != null && LIMITES[k] && g >= LIMITES[k][0] && g <= LIMITES[k][1] && S.reg !== "global";
    return '<div class="barra s-barra" aria-hidden="true"><div class="s-ref" style="left:' + p(r.v) + '%"></div><div class="punto" style="left:' + Math.max(2, Math.min(98, p(v))) + '%"></div></div>' +
      '<div class="rango"><span>Su sector en ' + esc(REG_ES[S.reg] || S.reg) + ": <b>" + esc(fmtRef(k, r.v)) + "</b>" + (gl ? " · en todo el mundo: " + esc(fmtRef(k, g)) : "") + "</span></div>";
  }
  function cajaSector(e, S, sec) {
    const fd = DAM.fecha_datos ? new Date(DAM.fecha_datos + "T12:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) : "";
    const clave = (k, t) => { const r = refSector(S, k); return r && !r.raro ? "<span><b>" + esc(fmtRef(k, r.v)) + "</b> " + t + "</span>" : ""; };
    return '<div class="sector-caja"><h3>Su sector: ' + esc(S.nombre) + ' <span class="s-en">(' + esc(S.ind) + ", " + esc(REG_ES[S.reg] || S.reg) + ")</span></h3>" +
      '<p class="s-cifras">' + ["per_ttm", "per_fwd", "ev_ebitda", "p_vc", "margen_operativo", "roe", "deuda_ebitda", "rent_dividendo"].map((k) => clave(k, RATIOS.ratios[k].corto)).join("") + "</p>" +
      (sec && sec.claves && sec !== SECT.sectores.general && !e.automatica ? "<p><b>Qué mirar:</b> " + esc(sec.claves) + "</p>" : "") +
      "<p>Industria y cifras de Aswath Damodaran (NYU Stern): " + esc(nf(S.d.n, 0)) + " empresas cotizadas de " + esc(REG_ES[S.reg] || S.reg) + ", datos del " + esc(fd) + " (se actualizan cada enero). " +
      "Cada ratio de abajo se compara con el de su sector: por debajo o por encima de un 15 % se considera una diferencia clara. Una empresa puede salirse de su sector por buenos motivos." +
      (S.fin ? " Al ser una empresa financiera, el EV/EBITDA, la deuda y los márgenes no son comparables y no se valoran." : "") +
      ' <a href="' + esc(DAM.fuente.url) + '" target="_blank" rel="noopener">Fuente ↗</a>' +
      (CICLICOS.test(S.ind) ? "</p><p class=\"s-ojo\"><b>Sector cíclico:</b> sus beneficios suben y bajan mucho con el ciclo. Un PER o un EV/EBITDA muy por debajo del sector suele indicar beneficios en máximos (que pueden no durar), no necesariamente una ganga; y al revés en los mínimos del ciclo. Mira también la evolución histórica y el PER forward." : "") + "</p></div>";
  }
  function competidoresHTML(e, S) {
    const c = COMP[e.isin]; if (!c || !c.lista || !c.lista.length) return "";
    const cols = ["per_ttm", "per_fwd", "ev_ebitda", "p_vc", "margen_operativo", "roe", "deuda_ebitda", "rent_dividendo"].map((k) => [k, RATIOS.ratios[k].corto || k]).filter(([k]) => !(S && S.fin && NO_FIN[k]));
    const celda = (k, v) => '<td class="num">' + (v == null ? "—" : esc(fmtRatio(k, v) || nf(v, 2))) + "</td>";
    const base = (DB && DB.empresas) || {};
    let h = '<section class="grupo"><h2>Frente a sus competidores</h2><div class="tabla-scroll"><table class="comp-tabla"><thead><tr><th>Empresa</th>' + cols.map(([, t]) => "<th>" + t + "</th>").join("") + "</tr></thead><tbody>";
    h += '<tr class="esta"><td>' + esc(e.nombre) + " <span class=\"c-sub\">(esta)</span></td>" + cols.map(([k]) => celda(k, e.ratios[k])).join("") + "</tr>";
    h += c.lista.map((x) => "<tr><td>" + '<a href="#/empresa/' + esc(x.isin) + '">' + esc(x.nombre) + "</a>" + (base[x.isin] ? ' <span class="s-base">en tu base</span>' : "") + "</td>" + cols.map(([k]) => celda(k, x.ratios[k])).join("") + "</tr>").join("");
    if (S) h += '<tr class="sector"><td>Su sector (' + esc(REG_ES[S.reg] || S.reg) + ")</td>" + cols.map(([k]) => { const r = refSector(S, k); return celda(k, r && !r.raro ? r.v : null); }).join("") + "</tr>";
    h += "</tbody></table></div>";
    h += '<p class="meta">Las mayores empresas de su misma industria y región según Damodaran. Ratios de la tabla «Statistics» de Yahoo Finance de cada una, del ' + esc(fechaES(c.fecha)) + " (se renuevan cada semana). La fila «Su sector» son las cifras de Damodaran de enero.</p></section>";
    return h;
  }

  function veredicto(k, v, rg) {
    if (!rg || v == null) return "";
    const [a, b] = rg;
    const pos = v < a ? "bajo" : v > b ? "alto" : "dentro";
    if (pos === "dentro") return '<span class="veredicto neutro">Dentro del rango de su sector</span>';
    const valor = { per_ttm: 1, per_fwd: 1, ev_ebitda: 1, p_vc: 1 }[k];
    let txt, cls;
    if (menosEsMejor[k]) { cls = pos === "bajo" ? "bien" : "mal"; txt = valor ? (pos === "bajo" ? "Más barata que su sector" : "Más cara que su sector") : (pos === "bajo" ? "Mejor que su sector" : "Peor que su sector"); }
    else if (masEsMejor[k]) { cls = pos === "alto" ? "bien" : "mal"; txt = pos === "alto" ? "Mejor que su sector" : "Peor que su sector"; }
    else { cls = "neutro"; txt = pos === "alto" ? "Por encima de su sector" : "Por debajo de su sector"; }
    return '<span class="veredicto ' + cls + '">' + txt + "</span>";
  }
  function barra(v, rg) {
    if (!rg || v == null) return "";
    const [a, b] = rg, span = b - a || 1;
    const lo = Math.min(a - span * 0.6, v), hi = Math.max(b + span * 0.6, v);
    const p = (x) => ((x - lo) / (hi - lo)) * 100;
    return '<div class="barra" aria-hidden="true"><div class="zona" style="left:' + p(a) + "%;width:" + (p(b) - p(a)) + '%"></div><div class="punto" style="left:' + Math.max(2, Math.min(98, p(v))) + '%"></div></div>' +
      '<div class="rango"><span>Rango normal del sector: ' + nf(a, 1) + "–" + nf(b, 1) + "</span></div>";
  }

  async function pintar(e) {
    await cargarSect().catch(() => {});
    pintarSync(e);
  }
  function pintarSync(e) {
    const sec = SECT.sectores[e.sector] || SECT.sectores.general;
    const fR = e.fuentes[e.fuenteRatios] || Object.values(e.fuentes)[0] || {};
    const fechaFuente = (f) => f && f.fecha ? (f.vivo ? "consultado el " + new Date(f.fecha).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : f.hora ? "dato del " + new Date(f.hora).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "dato del " + fechaES(f.fecha)) : "";
    let h = '<a class="volver" href="#/">← Volver a mercados</a>';
    h += '<div class="e-cab"><div><h1 class="tit">' + esc(e.nombre) + "</h1>";
    h += '<p class="e-meta"><span>ISIN <b>' + esc(e.isin) + "</b></span><span>Ticker <b>" + esc(e.ticker) + "</b></span>" + (e.bolsa ? "<span>" + esc(e.bolsa) + "</span>" : "") + (e.pais ? "<span>" + esc(e.pais) + "</span>" : "") + "<span>Sector: <b>" + esc(sec.nombre) + "</b>" + (e.industria ? " (" + esc(e.industria) + ")" : "") + "</span></p>";
    if (e.descripcion) h += '<p class="e-desc">' + esc(e.descripcion) + "</p>";
    h += '<div id="avisos-ficha"></div>';
    h += e.origen === "finnhub" ? '<span class="etiqueta vivo">Datos en vivo · Finnhub</span>' : '<span class="etiqueta">Ficha de tu base · actualizada el ' + esc(fechaES(fR.fecha)) + "</span>" +
      (e.origen === "base" ? '<a class="btn sec btn-act" href="' + esc(urlPeticion(e.isin, e.nombre, "actualizar")) + '" target="_blank" rel="noopener" title="Vuelve a descargar ahora sus ratios, analistas y agenda (unos 3 minutos)">↻ Pedir actualización</a>' : "");
    h += "</div>";
    if (e.precio) {
      const p = e.precio, fp = e.fuentes[p.fuente] || {};
      const pe = p.v_eur != null ? p.v_eur : aEUR(p.v, e.divisa), esEUR = (e.divisa || "EUR") === "EUR";
      h += '<div class="e-precio"><div class="peq">Precio en euros</div><div class="grande">' + (pe != null ? nf(pe, 2) + " €" : nf(p.v, 2) + " " + esc(e.divisa)) + "</div>";
      const mon = p.moneda || e.divisa;
      if (!esEUR && pe != null) h += '<div class="peq">' + nf(p.v, 2) + " " + esc(mon === "GBp" ? "peniques (GBp)" : mon) + " en su bolsa · cambio EUR/" + esc(e.divisa === "GBp" ? "GBP" : e.divisa) + " " + nf(FXR[e.divisa === "GBp" ? "GBP" : e.divisa], 4) + " (Yahoo Finance)</div>";
      if (p.cambio_pct != null) h += '<div class="cambio ' + (p.cambio_pct >= 0 ? "pos" : "neg") + '">' + (p.cambio_pct >= 0 ? "+" : "") + nf(p.cambio_pct, 2) + " % hoy</div>";
      h += '<div class="peq">' + (fp.vivo ? "Consultado el " + esc(new Date(p.fecha).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })) : "Precio del " + esc(fechaES(p.fecha)) + (p.nota ? " (" + esc(p.nota) + ")" : "") + ". El gráfico de abajo se actualiza cada 5 min en horario de mercado.") +
        ' · <a href="' + esc(fp.url) + '" target="_blank" rel="noopener">Fuente ↗</a></div>';
      const mc = e.ratios.cap_bursatil != null ? aEUR(e.ratios.cap_bursatil, e.divisa === "GBp" ? "GBP" : e.divisa) : null, ev = e.ratios.ev != null ? aEUR(e.ratios.ev, e.divisa === "GBp" ? "GBP" : e.divisa) : null;
      if (mc) h += '<div class="peq">Capitalización: ' + nf(mc / 1000, 2) + " mil millones €" + (ev ? " · Valor de empresa (EV): " + nf(ev / 1000, 2) + " mil millones €" : "") + "</div>";
      h += '<div class="peq ls-precio" id="precio-ls" hidden></div></div>';
    }
    h += "</div>";
    h += '<p class="proxima-cita" id="proxima-cita" hidden></p>';
    h += '<div class="fuente-sel" id="fuente-sel" hidden><span>Precio de:</span><div class="g-rangos"><button data-f="origen">Su bolsa (Yahoo)</button><button data-f="ls">Como Trade Republic</button></div></div>';
    h += '<div class="grafico-empresa g-tarjeta" id="tv-emp"></div>' + enlaceTV(e.tv, e.isin);
    if (e.notas && e.notas.length) h += '<div class="notas">' + e.notas.map((n) => "<p>" + esc(n) + "</p>").join("") + "</div>";
    if (e.tipo === "etf" || e.tipo === "fondo") {
      const x = e.etf || {}, idx = e.indice && UNI ? UNI.indices.find((i) => i.id === e.indice) : null;
      const esETF = e.tipo === "etf";
      h += '<section class="grupo"><h2>Datos del ' + (esETF ? "ETF" : "fondo") + '</h2><div class="analistas">' +
        '<div class="kpi"><div class="k">Comisión anual (TER)</div><div class="v">' + (x.ter ? nf(x.ter, 2) + " %" : "—") + "</div></div>" +
        '<div class="kpi"><div class="k">Patrimonio</div><div class="v">' + (x.patrimonio != null ? nf(aEUR(x.patrimonio, e.divisa) / 1000, 2) + " mil M€" : "—") + "</div></div>" +
        '<div class="kpi"><div class="k">Gestora</div><div class="v" style="font-size:18px">' + esc(x.gestora || "—") + "</div></div>" +
        '<div class="kpi"><div class="k">Índice que replica</div><div class="v" style="font-size:18px">' + esc(idx ? idx.nombre : (x.categoria || "—")) + "</div></div></div>" +
        '<p class="meta">Fuente: <a href="' + esc((e.fuentes.yf || {}).url) + '" target="_blank" rel="noopener">Yahoo Finance ↗</a></p></section>';
      h += composicionHTML(e);
      h += tesisHTML(e);
      if (esETF) h += '<div class="explica"><h3>¿Por qué tu bróker muestra otra variación que el índice?</h3>' +
        "<p>El índice se mide desde el cierre oficial de su bolsa (en España, a las 17:30). Trade Republic mide el ETF desde su último precio en LS Exchange, que cotiza hasta las 23:00 y sigue moviéndose con los futuros cuando la bolsa ya ha cerrado. Si el mercado sube o baja por la tarde-noche, el ETF se lo apunta ese mismo día y el índice al día siguiente.</p>" +
        "<p>En pocos días se compensan: compara periodos de 1 mes o más y verás que el ETF y su índice (línea gris) casi coinciden. La pequeña diferencia restante es la comisión, los dividendos (en los ETF de acumulación) y el tipo de cambio.</p></div>";
      h += '<div class="fuentes"><h2>Fuentes de esta ficha</h2><ul>' + Object.values(e.fuentes).map((f) => '<li><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.nombre) + "</a>" + (f.fecha ? " · " + esc(fechaFuente(f)) : "") + "</li>").join("") + "</ul></div>";
      h += botonesGitHub(e.isin, e.nombre, "vivo");
      $("#empresa").innerHTML = h;
      return trasPintar(e);
    }
    h += analistasHTML(e);
    h += tesisHTML(e);
    const S = sectorDam(e);
    if (S) h += cajaSector(e, S, sec);
    else h += '<div class="sector-caja"><h3>Cómo se valora este sector: ' + esc(sec.nombre) + "</h3><p>" + esc(sec.claves) + "</p>" +
      (sec.ref ? "<p>Referencia (mediana en EE. UU., Damodaran, enero 2026): " + (sec.ref.ev_ebitda ? "EV/EBITDA " + nf(sec.ref.ev_ebitda, 1) + "x" : "") + (sec.ref.per_fwd ? " · PER forward " + nf(sec.ref.per_fwd, 1) + "x" : "") + ' (' + esc(sec.ref.damodaran) + ') · <a href="' + esc(SECT.fuente_referencia.url_ev_ebitda) + '" target="_blank" rel="noopener">Fuente ↗</a></p>' : "") +
      "<p>" + esc(SECT.nota) + " No he podido identificar su industria en la lista de Damodaran, así que uso este rango orientativo.</p></div>";

    const paneles = [];
    RATIOS.grupos.forEach((g) => {
      const items = g.ratios.filter((k) => k in e.ratios);
      if (!items.length) return;
      const h0 = h; h = "";
      items.forEach((k) => {
        const def = RATIOS.ratios[k], v = e.ratios[k], txt = fmtRatio(k, v), rg = sec.rangos && sec.rangos[k];
        const ver = txt ? (S ? veredictoSector(k, v, S) : veredicto(k, v, rg)) : "";
        h += '<article class="ratio' + (/veredicto bien/.test(ver) ? " es-bien" : /veredicto mal/.test(ver) ? " es-mal" : "") + '" id="r-' + k + '"><div class="ratio-cab"><span class="ratio-nom">' + esc(def.en || def.nombre) + '</span><span class="ratio-val' + (txt ? "" : " na") + '">' + (txt || "Sin dato") + "</span></div>";
        h += '<p class="ratio-exp">' + esc(def.que_es) + "</p>";
        if (txt) h += S ? (barraSector(k, v, S) + veredictoSector(k, v, S)) : (barra(v, rg) + veredicto(k, v, rg));
        if (k === "per_ttm" && e.control_per && v > 0) {
          const cp = e.control_per, dif = (v / cp.per - 1) * 100;
          const mill = (x) => nf((aEUR(x, cp.moneda) != null ? aEUR(x, cp.moneda) : x) / 1e6, 0) + (aEUR(x, cp.moneda) != null ? " M€" : " M " + esc(cp.moneda));
          h += Math.abs(dif) > 10
            ? '<p class="control-per mal">⚠ <b>Cifras de Yahoo no coherentes.</b> Con su propia capitalización (' + mill(cp.cap) + ") y su beneficio neto de 12 meses (" + mill(cp.beneficio) + ") el PER sería <b>" + nf(cp.per, 1) + "x</b>, no " + nf(v, 1) + "x" +
              (cp.bpa ? " (Yahoo usa un BPA de " + nf(cp.bpa, 2) + ")" : "") + ". Otras webs, como Investing, suelen calcularlo así. Contrástalo con las cuentas de la empresa.</p>"
            : '<p class="control-per ok">✓ Comprobado: capitalización ÷ beneficio neto de 12 meses da ' + nf(cp.per, 1) + "x, coherente con el PER de Yahoo.</p>";
        }
        h += '<details class="mas"><summary>Cómo leerlo</summary><p>' + esc(def.como_leer) + "</p>" + (def.ojo ? "<p><b>Ojo:</b> " + esc(def.ojo) + "</p>" : "") + "</details>";
        const fK = (e.fuenteDe && e.fuenteDe[k] && e.fuentes[e.fuenteDe[k]]) || fR;
        h += '<div class="ratio-pie"><span>' + esc(fechaFuente(fK)) + (fK !== fR ? " · " + esc(fK.nombre || "") : "") + ((e.calculados || []).includes(k) && fK === fR ? " · cálculo propio con cifras de esta fuente" : "") + "</span>" + (fK.url ? '<a class="fuente-btn" href="' + esc(fK.url) + '" target="_blank" rel="noopener" title="' + esc(fK.nombre) + '">Fuente ↗</a>' : "") + "</div></article>";
      });
      // resumen de la pestaña: cuántos ratios salen mejor, peor o en línea con su sector
      const bien = (h.match(/veredicto bien/g) || []).length, mal = (h.match(/veredicto mal/g) || []).length, neutro = (h.match(/veredicto neutro/g) || []).length;
      const res = bien + mal + neutro ? '<p class="pest-res">Frente a su sector: ' + [bien ? '<span class="pos">' + bien + " mejor" + (bien > 1 ? "es" : "") + "</span>" : "", mal ? '<span class="neg">' + mal + " peor" + (mal > 1 ? "es" : "") + "</span>" : "", neutro ? neutro + " en línea o sin valorar" : ""].filter(Boolean).join(" · ") + "</p>" : "";
      paneles.push([g.id, g.pestana || g.nombre, bien || mal ? (bien ? "✓" + bien : "") + (bien && mal ? " " : "") + (mal ? "✗" + mal : "") : String(items.length),
        '<section class="grupo"><h2>' + esc(g.nombre) + "</h2>" + res + '<div class="ratios">' + h + "</div></section>"]);
      h = h0;
    });
    const comp = competidoresHTML(e, S);
    const liq = liquidezHTML(e);
    if (liq) paneles.push(["liquidez", "Liquidez", liquidezHTML.nivel || "", liq]);
    if (comp) paneles.push(["competidores", "Competidores", String((COMP[e.isin] || { lista: [] }).lista.length), comp]);
    if (paneles.length) {
      const guardada = (() => { try { return localStorage.getItem("pestRatios"); } catch (err) { return null; } })();
      const act = paneles.some((p) => p[0] === guardada) ? guardada : paneles[0][0];
      h += '<div class="ratios-pest" id="ratios-pest"><nav class="ag-pest" role="tablist">' + paneles.map(([id, t, n]) => '<button role="tab" data-p="' + id + '" aria-selected="' + (id === act) + '"' + (id === act ? ' class="on"' : "") + ">" + esc(t) +
        (n ? ' <span class="n">' + esc(n) + "</span>" : "") + "</button>").join("") + "</nav>" +
        paneles.map(([id, , , html]) => '<div class="ag-panel" role="tabpanel" data-p="' + id + '"' + (id === act ? "" : " hidden") + ">" + html + "</div>").join("") + "</div>";
    }

    // Histórico (solo Finnhub)
    if (e.hist) {
      const cands = [["pe", "PER", false], ["evEbitda", "EV/EBITDA", false], ["netMargin", "Margen neto (%)", true], ["operatingMargin", "Margen operativo (%)", true], ["roe", "ROE (%)", true], ["eps", "Beneficio por acción", false]];
      const ok = cands.filter((c) => Array.isArray(e.hist[c[0]]) && e.hist[c[0]].length > 2);
      if (ok.length) {
        h += '<section class="grupo"><h2>Evolución histórica (anual)</h2><div class="hist">' + ok.map((c) => '<div class="hist-caja"><h3>' + c[1] + '</h3><svg class="hist-svg" data-serie="' + c[0] + '" data-pct="' + (c[2] ? 1 : 0) + '" role="img" aria-label="' + c[1] + ' por año"></svg></div>').join("") + "</div>";
        h += '<p class="meta">Fuente: <a href="' + esc(e.fuentes.fh.url) + '" target="_blank" rel="noopener">Finnhub ↗</a></p></section>';
      }
    }

    // Fuentes
    h += '<div class="fuentes"><h2>Fuentes de esta ficha</h2><ul>' + Object.values(e.fuentes).map((f) => '<li><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.nombre) + "</a>" + (f.fecha ? " · " + esc(fechaFuente(f)) : "") + "</li>").join("") + "</ul></div>";
    h += botonesGitHub(e.isin, e.nombre, "vivo");
    if (e.origen === "finnhub" || e.origen === "base_vivo") h = h.replace('<div class="acciones">', '<div class="acciones"><button type="button" class="btn sec" id="refrescar">Refrescar datos</button>');

    $("#empresa").innerHTML = h;
    pestanas($("#ratios-pest"), (id) => { try { localStorage.setItem("pestRatios", id); } catch (err) {} });
    trasPintar(e);
  }
  /* ---------- Opinión de los analistas ---------- */
  const RECS = [["strongBuy", "Compra fuerte", "#1f9d55"], ["buy", "Comprar", "#8fd4a8"], ["hold", "Mantener", "#b5b3ab"], ["sell", "Vender", "#f08a7a"], ["strongSell", "Venta fuerte", "#d93a3a"]];
  const CLAVE_ES = { strong_buy: "strongBuy", buy: "buy", hold: "hold", sell: "sell", strong_sell: "strongSell", underperform: "sell", outperform: "buy" };
  function consensoDeMedia(m) { return m == null ? null : m <= 1.5 ? "strongBuy" : m <= 2.5 ? "buy" : m <= 3.5 ? "hold" : m <= 4.5 ? "sell" : "strongSell"; }
  /* ---------- Liquidez: cuánto se negocia y cuántas acciones se pueden comprar de verdad (Yahoo, «Share Statistics») ---------- */
  function liquidezHTML(e) {
    liquidezHTML.nivel = "";
    const n = e.negociacion; if (!n || (!n.vol_3m && !n.acciones)) return "";
    const pEur = e.precio && e.precio.v_eur, f = e.fuentes && e.fuentes.yf;
    const mill = (x) => x == null ? null : x >= 1e9 ? nf(x / 1e9, 2) + " mil M" : x >= 1e6 ? nf(x / 1e6, x >= 1e8 ? 0 : 1) + " M" : x >= 1e4 ? nf(x / 1e3, 0) + " mil" : nf(x, 0);
    const eurM = (x) => x == null ? null : x >= 1e6 ? nf(x / 1e6, x >= 1e8 ? 0 : 1) + " M€" : nf(x / 1e3, 0) + " mil €";
    const e3 = n.vol_3m && pEur ? n.vol_3m * pEur : null, e10 = n.vol_10d && pEur ? n.vol_10d * pEur : null;
    const pctFlot = n.flotante && n.acciones ? Math.min(100, (n.flotante / n.acciones) * 100) : null;
    const rot = n.vol_3m && n.flotante ? (n.vol_3m / n.flotante) * 100 : null;
    // nivel según los euros que se negocian al día (aprox.): referencia práctica para un particular
    const nivel = e3 == null ? null : e3 >= 50e6 ? ["Muy alta", "bien", "Se negocia muchísimo: la horquilla suele ser mínima y puedes entrar o salir al instante sin mover el precio."]
      : e3 >= 5e6 ? ["Alta", "bien", "Se negocia lo suficiente para que la horquilla sea pequeña en horario de su bolsa."]
      : e3 >= 0.5e6 ? ["Media-baja", "", "Liquidez justa: en horario de su bolsa va bien, pero fuera de él (p. ej. en LS por la noche) la horquilla puede abrirse bastante."]
      : ["Baja", "mal", "Se negocia poco: la horquilla puede ser ancha y comerse parte de la rentabilidad. Mejor operar con órdenes limitadas y en horario de su bolsa."];
    const tarjeta = (nom, val, exp, extra) => '<article class="ratio"><div class="ratio-cab"><span class="ratio-nom">' + esc(nom) + '</span><span class="ratio-val' + (val ? "" : " na") + '">' + (val || "Sin dato") + "</span></div>" +
      '<p class="ratio-exp">' + esc(exp) + "</p>" + (extra ? '<p class="ratio-exp peq">' + extra + "</p>" : "") + "</article>";
    liquidezHTML.nivel = nivel ? nivel[0] : "";
    let h = '<section class="grupo liquidez"><h2>Liquidez y negociación</h2>';
    if (nivel) h += '<p class="liq-nivel liq-' + (nivel[1] || "media") + '"><b>Liquidez ' + esc(nivel[0].toLowerCase()) + "</b> · se negocian unos " + esc(eurM(e3)) + " al día. " + esc(nivel[2]) + "</p>";
    h += '<div class="ratios">' +
      tarjeta("Avg Vol (3 month)", n.vol_3m ? mill(n.vol_3m) + " /día" : null, "Volumen medio (en acciones; M = millones): cuántas acciones cambian de manos cada día, de media en los últimos 3 meses. Es el mejor indicador de liquidez: cuanto más se negocia, más fácil es comprar o vender sin mover el precio.", e3 ? "≈ " + esc(eurM(e3)) + " al día al precio actual" : "") +
      tarjeta("Avg Vol (10 day)", n.vol_10d ? mill(n.vol_10d) + " /día" : null, "Lo mismo, pero de los últimos 10 días. Si es mucho mayor que el de 3 meses, hay un interés reciente (noticias, resultados); si es mucho menor, la acción está más parada de lo habitual.", e10 ? "≈ " + esc(eurM(e10)) + " al día" + (n.vol_3m ? " · " + (n.vol_10d >= n.vol_3m ? "+" : "") + nf((n.vol_10d / n.vol_3m - 1) * 100, 0) + " % frente a 3 meses" : "") : "") +
      tarjeta("Shares Outstanding", n.acciones ? mill(n.acciones) : null, "Acciones en circulación: todas las que existen. Precio × acciones = capitalización. Por sí solo no dice si es líquida: una empresa con miles de millones de acciones a céntimos puede negociarse mucho o casi nada.", "") +
      tarjeta("Float", n.flotante ? mill(n.flotante) : null, "Capital flotante: las acciones que se pueden comprar y vender de verdad en bolsa (no cuenta las de accionistas de control, el Estado o la propia empresa). Un flotante pequeño suele ir con menos liquidez y movimientos más bruscos.", pctFlot != null ? esc(nf(pctFlot, 1)) + " % de todas las acciones" + (n.pct_directivos != null && pctFlot + n.pct_directivos > 110 ? ". Ojo: no cuadra con el % en manos de directivos (" + esc(nf(n.pct_directivos, 1)) + " %); Yahoo calcula el flotante con otra fuente y a veces no descuenta a los accionistas de control, así que el flotante real puede ser menor." : "") : "") +
      tarjeta("Rotación diaria", rot != null ? nf(rot, 2) + " %" : null, "Parte del flotante que se negocia cada día (volumen medio de 3 meses ÷ flotante). Por encima del 0,5 % es una acción muy activa; por debajo del 0,1 %, poco negociada.", "") +
      tarjeta("% Held by Insiders", n.pct_directivos != null ? nf(n.pct_directivos, 1) + " %" : null, "Porcentaje en manos de directivos, consejeros y accionistas de control. Alto alinea sus intereses con los tuyos, pero deja menos acciones para negociar.", "") +
      tarjeta("% Held by Institutions", n.pct_instituciones != null ? nf(n.pct_instituciones, 1) + " %" : null, "Porcentaje en manos de fondos, bancos y aseguradoras. Mucha presencia institucional suele dar más liquidez y más seguimiento de analistas.", n.pct_instituciones > 100 ? "Más del 100 %: Yahoo suma las posiciones declaradas por cada institución y algunas se cuentan dos veces (préstamo de acciones, posiciones cortas). Tómalo como «casi todo en manos institucionales»." : "") +
      "</div>";
    h += '<p class="meta">La horquilla (diferencia entre precio de compra y de venta) no la publica ninguna fuente gratuita en directo: mírala en tu bróker antes de operar. En acciones de céntimos, un solo céntimo de horquilla puede ser varios puntos porcentuales. Datos de ' +
      (f && f.url ? '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">Yahoo Finance · estadísticas</a>' : "Yahoo Finance") + (n.fecha ? " (" + esc(fechaES(n.fecha)) + ")" : "") + "; los euros, al precio actual.</p></section>";
    return h;
  }
  function analistasHTML(e) {
    let A = null;
    const y = ANA[e.isin];
    if (y && y.actual) {
      const pr = (e.precio && e.precio.moneda === y.objetivo.moneda && e.precio.v) || y.precio;
      A = { c: y.actual, media: y.media, clave: CLAVE_ES[y.clave] || consensoDeMedia(y.media), obj: y.objetivo, precio: pr, moneda: y.objetivo.moneda, hist: y.historico,
        fuente: y.fuente, fecha: y.fecha, n: y.n };
    } else if (e.analistas && e.analistas.recs) {
      const r = e.analistas.recs, f = e.fuentes[e.analistas.fuente] || {}, tot = RECS.reduce((a, [k]) => a + (r[k] || 0), 0);
      const media = tot ? (r.strongBuy * 1 + r.buy * 2 + r.hold * 3 + r.sell * 4 + r.strongSell * 5) / tot : null;
      A = { c: r, media, clave: consensoDeMedia(media), obj: null, fuente: { nombre: f.nombre, url: f.url }, fecha: null, periodo: e.analistas.periodo };
    }
    let h = '<section class="grupo"><h2>Opinión de los analistas</h2>';
    if (!A) {
      const a = e.analistas;
      if (a && a.consenso) h += '<p class="meta">Consenso: <b>' + esc(a.consenso) + "</b> (" + esc(a.n) + " analistas). Todavía no tengo el desglose por recomendación; aparecerá en la próxima actualización diaria.</p>";
      else h += '<p class="meta">Sin datos de analistas para este valor.</p>';
      return h + "</section>";
    }
    const c = A.c, tot = RECS.reduce((a, [k]) => a + (c[k] || 0), 0) || 1, cons = RECS.find(([k]) => k === A.clave);
    h += '<div class="an-cab"><div><div class="k">Consenso</div><div class="an-cons" style="color:' + (cons ? cons[2] : "var(--ink)") + '">' + (cons ? cons[1] : "—") + "</div>" +
      (A.media != null ? '<div class="meta">Nota media ' + nf(A.media, 2) + " sobre 5 (1 = compra fuerte, 5 = venta fuerte)</div>" : "") + "</div>" +
      '<div><div class="k">Analistas</div><div class="an-n">' + tot + "</div></div></div>";
    h += '<div class="recs" role="img" aria-label="Reparto de recomendaciones">' + RECS.map(([k, , col]) => (c[k] ? '<span style="width:' + (c[k] / tot) * 100 + "%;background:" + col + '"></span>' : "")).join("") + "</div>";
    h += '<table class="an-tabla"><tbody>' + RECS.map(([k, nom, col]) => '<tr><td><i style="background:' + col + '"></i><span style="color:' + col + '">' + nom + '</span></td><td class="num">' + (c[k] || 0) +
      '</td><td class="num meta">' + Math.round(((c[k] || 0) / tot) * 100) + " %</td></tr>").join("") + "</tbody></table>";
    if (A.obj && A.obj.media) {
      const eu = (v) => (v == null ? "—" : aEUR(v, A.moneda) != null ? nf(aEUR(v, A.moneda), 2) + " €" : nf(v, 2) + " " + esc(A.moneda || ""));
      const pot = A.precio ? (A.obj.media / A.precio - 1) * 100 : null;
      h += '<div class="analistas"><div class="kpi"><div class="k">Precio objetivo medio</div><div class="v">' + eu(A.obj.media) + "</div></div>" +
        '<div class="kpi"><div class="k">Potencial</div><div class="v cambio ' + (pot >= 0 ? "pos" : "neg") + '">' + (pot == null ? "—" : (pot >= 0 ? "+" : "") + nf(pot, 1) + " %") + "</div></div>" +
        '<div class="kpi"><div class="k">Objetivo más bajo</div><div class="v">' + eu(A.obj.bajo) + "</div></div>" +
        '<div class="kpi"><div class="k">Objetivo más alto</div><div class="v">' + eu(A.obj.alto) + "</div></div></div>";
    }
    if (A.hist && A.hist.length > 1) {
      const et = { "0m": "Este mes", "-1m": "Hace 1 mes", "-2m": "Hace 2 meses", "-3m": "Hace 3 meses" };
      h += '<details class="mas"><summary>Cómo ha cambiado en los últimos meses</summary><table class="an-hist"><thead><tr><th></th>' + RECS.map(([, n, col]) => '<th style="color:' + col + '">' + n + "</th>").join("") + "</tr></thead><tbody>" +
        A.hist.map((r) => "<tr><td>" + (et[r.periodo] || esc(r.periodo)) + "</td>" + RECS.map(([k]) => '<td class="num">' + r[k] + "</td>").join("") + "</tr>").join("") + "</tbody></table></details>";
    }
    h += '<p class="meta">' + (A.fecha ? "Dato del " + esc(new Date(A.fecha).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })) + " (se actualiza a diario)" : "Recomendaciones del mes " + esc(A.periodo || "") + " (en vivo)") +
      ' · <a href="' + esc(A.fuente.url) + '" target="_blank" rel="noopener">Fuente: ' + esc(A.fuente.nombre) + " ↗</a>. Los analistas recomiendan comprar mucho más a menudo que vender: tómalo como una opinión más.</p>";
    return h + "</section>";
  }

  function composicionHTML(e) {
    const c = e.composicion;
    const barra = (nom, peso, max, sub) => '<li><div class="c-fila"><span class="c-nom">' + esc(nom) + (sub ? ' <span class="c-sub">' + esc(sub) + "</span>" : "") +
      '</span><span class="c-peso">' + nf(peso, 2) + ' %</span></div><div class="c-barra"><i style="width:' + Math.max(2, (peso / max) * 100).toFixed(1) + '%"></i></div></li>';
    const ext = e.tipo === "etf" ? '<a href="https://www.justetf.com/es/etf-profile.html?isin=' + esc(e.isin) + '" target="_blank" rel="noopener">justETF ↗</a>' : "el último informe mensual (factsheet) del fondo";
    if (!c) return '<section class="grupo"><h2>Composición</h2><p class="meta">Yahoo Finance no publica todavía la composición de este ' + (e.tipo === "etf" ? "ETF" : "fondo") +
      ". Se vuelve a intentar cada semana. Mientras tanto puedes verla en la web de la gestora o en " + ext + ".</p></section>";
    let h = '<section class="grupo"><h2>Composición</h2><div class="comp-grid">';
    if (c.top && c.top.length) {
      const suma = c.top.reduce((a, x) => a + x.peso, 0), max = Math.max(...c.top.map((x) => x.peso));
      h += '<div class="comp-caja"><h3>Las ' + c.top.length + " mayores posiciones</h3><ol class=\"comp-lista\">" + c.top.map((x) => barra(x.nombre || x.simbolo, x.peso, max, x.simbolo)).join("") +
        '</ol><p class="meta">Suman el ' + nf(suma, 1) + " % del total. El resto se reparte entre las demás empresas del índice.</p></div>";
    } else h += '<div class="comp-caja"><h3>Mayores posiciones</h3><p class="meta">Yahoo no da las posiciones de este producto, solo el reparto por sectores. Lista completa en la web de la gestora o en ' + ext + ".</p></div>";
    const sec = Object.entries(c.sectores || {});
    if (sec.length) { const max = sec[0][1]; h += '<div class="comp-caja"><h3>Por sectores</h3><ol class="comp-lista">' + sec.map(([k, v]) => barra(k, v, max)).join("") + "</ol></div>"; }
    h += '</div><p class="meta">Datos del ' + esc(fechaES(c.fecha)) + ' (se refrescan cada semana) · <a href="' + esc(c.fuente.url) + '" target="_blank" rel="noopener">Fuente: Yahoo Finance ↗</a> · Composición completa: ' + ext + "</p></section>";
    return h;
  }

  function trasPintar(e) {
    proximaCita(e).catch(() => {});
    avisosDe(e.isin).then((xs) => { const el = $("#avisos-ficha"); if (el && xs.length) el.innerHTML = '<div class="aviso-dato"><b>⚠ Dato en revisión.</b> ' + xs.map(esc).join(" ") + " Lo reviso en la próxima revisión semanal; mientras, contrástalo en la fuente.</div>"; });
    const bolsaDe = (c) => ({ US: "us", JP: "jp", HK: "hk" })[c] || "eu";
    const idx = e.indice && UNI ? UNI.indices.find((i) => i.id === e.indice) : null;
    let bolsaTR = "ls", nombreTR = "LS Exchange";
    const dibujar = (f) => Grafico.grande($("#tv-emp"), { id: f === "ls" ? e.isin + "_ls" : e.isin, etiqueta: esc(e.nombre) + (f === "ls" ? ' <span class="fut">' + nombreTR + "</span>" : ""),
      bolsa: f === "ls" ? bolsaTR : e.tipo === "fondo" ? "fondo" : bolsaDe((e.isin || "").slice(0, 2)), comparar: idx ? { id: idx.id, nombre: esc(idx.nombre) } : null });
    Grafico.cargar(e.isin + "_ls").then((d) => {
      const pct = d.cierre_anterior ? (d.ultimo / d.cierre_anterior - 1) * 100 : null, pl = $("#precio-ls");
      const tg = d.bolsa === "tradegate";
      if (tg) { bolsaTR = "tradegate"; nombreTR = "Tradegate"; }
      if (pl) { pl.hidden = false; pl.innerHTML = 'En <a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + nombreTR + " ↗</a> " +
        (tg ? "(donde la cotiza ahora Trade Republic, porque LS Exchange no la negocia)" : "(la de Trade Republic)") + ": <b>" + nf(d.ultimo, 2) + " €</b>" +
        (pct != null ? ' <span class="' + (pct >= 0 ? "pos" : "neg") + '">' + (pct >= 0 ? "+" : "") + nf(pct, 2) + " %</span> desde su cierre " + (tg ? "anterior" : "de las 23:00") : "") +
        (tg && d.tradegate && d.tradegate.compra && d.tradegate.venta ? ' <span class="meta">· compra ' + nf(d.tradegate.compra, 2) + " / venta " + nf(d.tradegate.venta, 2) + " €</span>" : ""); }
      const sel = $("#fuente-sel"); if (!sel) return;
      sel.hidden = false;
      const marcarF = (f) => sel.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.f === f));
      const f0 = store.get("fuentePrecio", "ls"); marcarF(f0); dibujar(f0);
      sel.onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; store.set("fuentePrecio", b.dataset.f); marcarF(b.dataset.f); dibujar(b.dataset.f); };
    }).catch(() => (avisoSinLS(e), dibujar("origen")).then((ok) => {
      if (!ok) $("#tv-emp").innerHTML = e.origen === "finnhub"
        ? '<div class="g-sin"><p>Esta empresa aún no está en tu base. Al guardarla, en unos 3 minutos tendrás aquí su gráfico en euros y en LS Exchange, y sus ratios pasarán a ser los de Yahoo Finance (renovados cada día), con el desglose de analistas y su agenda de resultados. Recarga la página pasado ese tiempo.</p>' + botonGuardar(e.isin, e.nombre) + '<p class="meta">Se abrirá GitHub con la petición ya escrita: solo tienes que pulsar «Create» (o «Submit new issue»).</p></div>'
        : '<p class="g-sin">El gráfico se genera en la próxima actualización de datos (cada 5 min en horario de mercado).</p>';
    }));
    const rb = $("#refrescar"); if (rb) rb.onclick = () => empresa(e.isin);
    document.querySelectorAll(".hist-svg").forEach((s) => dibujarHist(s, e.hist[s.dataset.serie], s.dataset.pct === "1"));
  }

  // Sin serie de LS Exchange (p. ej., tras un cambio de ISIN que LS aún no cotiza): se explica por qué no sale el gráfico «como Trade Republic»
  function avisoSinLS(e) {
    const pl = $("#precio-ls");
    if (!pl || e.tipo === "fondo") return;
    pl.hidden = false;
    pl.innerHTML = '<span class="meta">LS Exchange (la bolsa de Trade Republic) no está publicando precios de este valor' +
      (e.isin_actual ? " desde su cambio de ISIN (ahora " + esc(e.isin_actual) + ", tras su agrupación de acciones)" : "") +
      ". Aquí ves el precio y el % de su bolsa; el de la app de Trade Republic puede no coincidir porque lo toma de otro mercado y desde otra referencia.</span>";
  }

  function dibujarHist(svg, serie, pct) {
    const d = serie.slice().reverse().filter((x) => x.v != null).slice(-12);
    if (d.length < 2) return;
    let vals = d.map((x) => x.v);
    if (pct && Math.max(...vals.map(Math.abs)) <= 1.5) vals = vals.map((v) => v * 100);
    const W = svg.clientWidth || 320, H = 150, ml = 40, mr = 10, mt = 10, mb = 22;
    const lo = Math.min(0, ...vals), hi = Math.max(...vals) || 1;
    const x = (i) => ml + (i * (W - ml - mr)) / (vals.length - 1), y = (v) => mt + (1 - (v - lo) / (hi - lo || 1)) * (H - mt - mb);
    const pts = vals.map((v, i) => x(i) + "," + y(v)).join(" ");
    const col = getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#1d5fd1";
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue("--line").trim() || "#ddd";
    let g = '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="' + lineCol + '"/>';
    g += '<polyline fill="none" stroke="' + col + '" stroke-width="2" points="' + pts + '"/>';
    g += '<circle cx="' + x(vals.length - 1) + '" cy="' + y(vals[vals.length - 1]) + '" r="4" fill="' + col + '"/>';
    g += '<text x="' + (ml - 6) + '" y="' + (y(hi) + 4) + '" text-anchor="end">' + nf(hi, 1) + '</text><text x="' + (ml - 6) + '" y="' + (y(lo) + 4) + '" text-anchor="end">' + nf(lo, 1) + "</text>";
    g += '<text x="' + ml + '" y="' + (H - 4) + '">' + esc(d[0].period.slice(0, 4)) + '</text><text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end">' + esc(d[d.length - 1].period.slice(0, 4)) + "</text>";
    g += '<text x="' + (x(vals.length - 1) - 6) + '" y="' + (y(vals[vals.length - 1]) - 8) + '" text-anchor="end" style="font-weight:600;fill:currentColor">' + nf(vals[vals.length - 1], 1) + "</text>";
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.innerHTML = g;
  }

  /* ---------- Guía ---------- */
  function guia() {
    cargarDatos.then(() => {
      const gs = RATIOS.grupos;
      $("#guia").innerHTML = '<div id="guia-pest"><nav class="ag-pest" role="tablist">' + gs.map((g, i) => '<button role="tab" data-p="' + g.id + '"' + (i ? "" : ' class="on"') + ">" + esc(g.pestana || g.nombre) + ' <span class="n">' + g.ratios.length + "</span></button>").join("") + "</nav>" +
        gs.map((g, i) => '<div class="ag-panel" data-p="' + g.id + '"' + (i ? " hidden" : "") + '><div class="guia-grupo"><h2>' + esc(g.nombre) + '</h2><div class="guia-rej">' + g.ratios.map((k) => {
          const r = RATIOS.ratios[k];
          return '<div class="guia-item"><h3>' + esc(r.en || r.nombre) + '</h3><p class="guia-es">En español: ' + esc(r.nombre) + "</p><p>" + esc(r.que_es) + "</p><p>" + esc(r.como_leer) + "</p>" + (r.ojo ? '<p class="o"><b>Ojo:</b> ' + esc(r.ojo) + "</p>" : "") + "</div>";
        }).join("") + "</div></div></div>").join("") + "</div>";
      pestanas($("#guia-pest"));
    });
  }

  /* ---------- Agenda de resultados ---------- */
  const cargarAgenda = () => Promise.all([
    fetch("data/agenda.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ empresas: {} })),
    fetch("data/agenda_manual.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ eventos: [] }))
  ]);
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function diaMes(iso) { const d = new Date(iso.length <= 10 ? iso + "T12:00:00Z" : iso); return { d: d.getDate(), m: MES[d.getMonth()], a: d.getFullYear(), obj: d }; }
  function fechaLarga(iso) { return new Date(iso.length <= 10 ? iso + "T12:00:00Z" : iso).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }
  const TIPO_EV = { resultados: ["Resultados", "t-res"], ex_dividendo: ["Fecha ex-dividendo", "t-div"], pago_dividendo: ["Pago de dividendo", "t-div"], evento: ["Evento", "t-ev"] };
  function eurDe(v, mon) { if (v == null) return "—"; const x = aEUR(v, mon); return x != null ? nf(x, 2) + " €" : nf(v, 2) + " " + esc(mon || ""); }
  function eurM(v, mon) { if (v == null) return null; const x = aEUR(v, mon); return x != null ? nf(x / 1e6, 0) + " M€" : null; }
  function eventosDe(ag, man) {
    const ev = [];
    Object.entries(ag.empresas || {}).forEach(([isin, a]) => (a.proximos || []).forEach((p) => ev.push(Object.assign({ isin, nombre: a.nombre, moneda: a.moneda, fuente: a.fuente }, p))));
    // Yahoo a menudo estima la fecha hasta que la empresa la anuncia (y otras fuentes dan días distintos): pendiente de confirmar salvo verificación manual
    ev.forEach((x) => { if (x.tipo === "resultados") x.hora_estimada = true; });
    (man.eventos || []).forEach((m) => {
      // un evento manual confirmado sustituye a la fecha estimada de Yahoo del mismo tipo y mes
      const i = ev.findIndex((x) => x.isin === m.isin && x.tipo === m.tipo && x.fecha.slice(0, 7) === m.fecha.slice(0, 7));
      // conserva la estimación de BPA/ingresos de Yahoo (la fecha y la fuente son las de la empresa)
      const prev = i >= 0 ? ev.splice(i, 1)[0] : {};
      ev.push(Object.assign({ confirmado: true, bpa_est: prev.bpa_est, ingresos_est: prev.ingresos_est, moneda: prev.moneda || (ag.empresas[m.isin] || {}).moneda }, m, { nombre: m.nombre || (DB.empresas[m.isin] || {}).nombre || m.isin }));
    });
    return ev;
  }
  function pestanas(cont, alCambiar) {
    if (!cont) return;
    altoCab();
    const nav = cont.querySelector(".ag-pest");
    nav.onclick = (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      const act = b.dataset.p;
      nav.querySelectorAll("button").forEach((x) => { const on = x.dataset.p === act; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
      cont.querySelectorAll(":scope > .ag-panel").forEach((x) => (x.hidden = x.dataset.p !== act));
      const top = cont.getBoundingClientRect().top + window.scrollY - (parseInt(getComputedStyle(document.documentElement).getPropertyValue("--alto-cab")) || 57) - 8;
      if (window.scrollY > top) window.scrollTo({ top, behavior: "smooth" });
      if (alCambiar) alCambiar(act);
    };
  }
  let GLOSARIO = null;
  const altoCab = () => { const t = document.querySelector(".top"); if (t) document.documentElement.style.setProperty("--alto-cab", t.offsetHeight + "px"); };
  window.addEventListener("resize", altoCab); window.addEventListener("load", altoCab);
  async function agenda() {
    altoCab();
    if (GLOSARIO === null) { const g = document.querySelector("#v-agenda .glosario"); GLOSARIO = g ? g.outerHTML : ""; if (g) g.remove(); }
    const cont = $("#agenda");
    cont.innerHTML = '<p class="cargando">Cargando agenda…</p>';
    await cargarDatos; await cargarFX;
    const [ag, man] = await cargarAgenda();
    const [mer, calg] = await Promise.all([
      fetch("data/mercado.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch("data/calendario_global.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    ]);
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const ev = eventosDe(ag, man).filter((x) => diaMes(x.fecha).obj >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const resu = await fetch("data/resumen_diario.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    const pResumen = resumenHTML(resu), pNoticias = mercadoHTML(mer);
    let h = '<section class="grupo"><h2>Próximas citas</h2>';
    if (!ev.length) h += '<p class="meta">No hay citas próximas en las empresas de tu base.</p>';
    else h += '<ol class="ag-lista">' + ev.map((x) => {
      const f = diaMes(x.fecha), [tn, tc] = TIPO_EV[x.tipo] || TIPO_EV.evento;
      let det = "";
      if (x.tipo === "resultados") {
        det = (x.bpa_est != null ? "BPA esperado: <b>" + eurDe(x.bpa_est, x.moneda) + "</b>" : "Sin estimación de BPA") + (eurM(x.ingresos_est, x.moneda) ? " · ingresos esperados: " + eurM(x.ingresos_est, x.moneda) : "");
      } else if (x.tipo !== "evento" && x.dividendo) det = "Dividendo anual: " + eurDe(x.dividendo, x.moneda) + " por acción";
      if (x.titulo) det = esc(x.titulo) + (det ? " · " + det : "");
      const estado = x.confirmado ? '<span class="ag-ok">Confirmado por la empresa</span>' : x.tipo === "resultados" ? '<span class="ag-est">Fecha según Yahoo' + (x.hora_estimada ? ", pendiente de confirmar" : "") + "</span>" : '<span class="ag-est">Según Yahoo</span>';
      const fu = x.fuente || {};
      return '<li class="ag-item"><div class="ag-fecha"><b>' + f.d + "</b><span>" + f.m + " " + String(f.a).slice(2) + '</span></div><div class="ag-cuerpo"><div class="ag-cab"><span class="ag-tipo ' + tc + '">' + tn +
        '</span><a href="#/empresa/' + esc(x.isin) + '">' + esc(x.nombre) + '</a></div><div class="ag-det">' + det + '</div><div class="ag-pie">' + esc(fechaLarga(x.fecha)) +
        (x.tipo === "resultados" && !x.hora_estimada && x.fecha.length > 10 ? " · " + new Date(x.fecha).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) + " h (Madrid)" : "") + " · " + estado +
        (fu.url ? ' · <a href="' + esc(fu.url) + '" target="_blank" rel="noopener">Fuente ↗</a>' : "") + "</div></div></li>";
    }).join("") + "</ol>";
    h += '<p class="meta">Las fechas de Yahoo pueden ser estimaciones hasta que la empresa las anuncia; en la revisión semanal las confirmo con la web de cada empresa y las marco como «Confirmado».</p></section>';
    // Últimos resultados
    const res = [];
    const limite = Date.now() - 200 * 864e5, sinDatos = [];
    Object.entries(ag.empresas || {}).forEach(([isin, a]) => {
      const r = (a.historico || [])[0];
      if (r && new Date(r.fecha).getTime() > limite) res.push(Object.assign({ isin, nombre: a.nombre, moneda: a.moneda, hist: a.historico }, r));
      else sinDatos.push('<a href="#/empresa/' + esc(isin) + '">' + esc(a.nombre) + "</a>");
    });
    res.sort((a, b) => b.fecha.localeCompare(a.fecha));
    h += '<section class="grupo"><h2>Últimos resultados publicados</h2>';
    if (!res.length) h += '<p class="meta">Sin datos.</p>';
    else h += '<div class="tabla-scroll"><table class="ag-tabla"><thead><tr><th>Empresa</th><th>Fecha</th><th>BPA esperado</th><th>BPA real</th><th>Sorpresa</th><th>Trimestres anteriores</th></tr></thead><tbody>' + res.map((r) =>
      '<tr><td><a href="#/empresa/' + esc(r.isin) + '">' + esc(r.nombre) + "</a></td><td>" + esc(diaMes(r.fecha).d + " " + diaMes(r.fecha).m + " " + diaMes(r.fecha).a) + '</td><td class="num">' + eurDe(r.bpa_est, r.moneda) + '</td><td class="num">' + eurDe(r.bpa_real, r.moneda) +
      '</td><td class="num ' + (r.sorpresa >= 0 ? "pos" : "neg") + '">' + (r.sorpresa == null ? "—" : (r.sorpresa >= 0 ? "+" : "") + nf(r.sorpresa, 1) + " %") + '</td><td class="ag-mini">' +
      r.hist.slice(1).map((x) => '<span class="' + (x.sorpresa >= 0 ? "pos" : "neg") + '" title="' + esc(diaMes(x.fecha).m + " " + diaMes(x.fecha).a) + ": esperado " + eurDe(x.bpa_est, r.moneda) + ", real " + eurDe(x.bpa_real, r.moneda) + '">' + (x.sorpresa == null ? "—" : (x.sorpresa >= 0 ? "+" : "") + nf(x.sorpresa, 0) + " %") + "</span>").join("") + "</td></tr>").join("") +
      "</tbody></table></div>";
    if (sinDatos.length) h += '<p class="meta">Yahoo no tiene el BPA de los últimos resultados de: ' + sinDatos.join(", ") + ". Los reviso a mano en la revisión semanal.</p>";
    h += '<p class="meta">BPA convertido a euros al cambio de hoy. Sorpresa = cuánto mejor (verde) o peor (rojo) que lo esperado por los analistas. Fuente: Yahoo Finance.</p></section>';
    // Noticias
    const not = [];
    Object.entries(ag.empresas || {}).forEach(([isin, a]) => (a.noticias || []).forEach((n) => not.push(Object.assign({ isin, nombre: a.nombre }, n))));
    not.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
    h += '<section class="grupo"><h2>Noticias sobre resultados</h2>';
    if (!not.length) h += '<p class="meta">Ninguna noticia reciente de medios fiables sobre resultados de tus empresas.</p>';
    else h += '<ul class="ag-noticias">' + not.slice(0, 30).map((n) => '<li><div class="ag-cab"><a class="chip peq" href="#/empresa/' + esc(n.isin) + '">' + esc(n.nombre) + '</a><span class="meta">' + esc(n.medio) + " · " + esc(n.fecha ? new Date(n.fecha).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "") +
      '</span></div><a class="ag-tit" href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.titulo) + " ↗</a>" + (n.resumen ? '<p class="ag-res">' + esc(n.resumen) + "</p>" : "") + "</li>").join("") + "</ul>";
    h += '<p class="meta">Solo medios de referencia (Reuters, Investing.com, Bloomberg, agencias y notas de prensa oficiales…) y solo noticias que mencionan a la empresa y hablan de resultados, objetivos o dividendos. Los titulares están en el idioma original.</p></section>';
    h += '<p class="meta">Agenda actualizada el ' + esc(ag.actualizado ? new Date(ag.actualizado).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "—") + " · se renueva cada día. Incluye las acciones de tu base (no ETF ni fondos).</p>";
    if (calg && calg.eventos) {   // tus empresas siempre, con su fecha de la agenda (confirmada si la hay)
      const limite = Date.now() + 120 * 864e5;
      const propias = ev.filter((x) => x.tipo === "resultados" && new Date(x.fecha).getTime() <= limite).map((x) => ({ empresa: x.nombre, isin: x.isin, base: true, tam: 6, fecha: x.fecha.slice(0, 10), rango: !x.confirmado, confirmado: !!x.confirmado }));
      const ids = new Set(propias.map((x) => x.isin));
      calg.eventos = calg.eventos.filter((x) => !ids.has(x.isin)).concat(propias).sort((a, b) => a.fecha.localeCompare(b.fecha) || b.tam - a.tam);
    }
    // Pestañas: cada tema en su panel, sin tener que bajar por toda la página
    const nCal = calg && calg.eventos ? calg.eventos.length : 0, nNot = mer && mer.destacadas ? Math.min(20, mer.destacadas.length) : 0;
    const PEST = [
      ["resumen", "Resumen del día", "", pResumen || '<p class="meta vacio">El resumen se publica de lunes a viernes hacia las 8:00. Todavía no hay ninguno.</p>'],
      ["noticias", "Noticias", nNot ? String(nNot) : "", pNoticias || '<p class="meta vacio">Sin noticias destacadas todavía.</p>'],
      ["resultados", "Calendario de resultados", nCal ? nf(nCal, 0) : "", (calendarioHTML(calg, ag) || '<p class="meta vacio">Calendario no disponible.</p>') + GLOSARIO],
      ["tuyas", "Tus empresas", ev.length ? String(ev.length) : "", h + GLOSARIO]
    ];
    const pedida = (location.hash.split("/")[2] || "").toLowerCase();
    let act = PEST.some((p) => p[0] === pedida) ? pedida : "resumen";
    cont.innerHTML = '<nav class="ag-pest" role="tablist">' + PEST.map(([id, t, n]) => '<button role="tab" data-p="' + id + '" aria-selected="' + (id === act) + '"' + (id === act ? ' class="on"' : "") + ">" + esc(t) + (n ? ' <span class="n">' + esc(n) + "</span>" : "") + "</button>").join("") + "</nav>" +
      PEST.map(([id, , , html]) => '<div class="ag-panel" role="tabpanel" data-p="' + id + '"' + (id === act ? "" : " hidden") + ">" + html + "</div>").join("");
    activarCalendario(calg);
    cont.querySelector(".ag-pest").onclick = (ev2) => {
      const b = ev2.target.closest("button"); if (!b) return;
      act = b.dataset.p;
      cont.querySelectorAll(".ag-pest button").forEach((x) => { const on = x.dataset.p === act; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
      cont.querySelectorAll(".ag-panel").forEach((x) => (x.hidden = x.dataset.p !== act));
      history.replaceState(null, "", "#/agenda/" + act);
      const top = cont.getBoundingClientRect().top + window.scrollY - 70; if (window.scrollY > top) window.scrollTo({ top, behavior: "smooth" });
    };
  }
  /* ---------- Resumen diario en español (lo escribe Claude cada mañana) ---------- */
  function resumenHTML(r) {
    if (!r || !r.claves || !r.claves.length) return "";
    const f = new Date(r.fecha), viejo = Date.now() - f.getTime() > 36 * 3600e3;
    const lnk = (u) => (/^https:\/\//.test(u || "") ? u : null);
    return '<section class="grupo resumen" id="resumen"><h2>Resumen del día' + (viejo ? ' <span class="s-en">(del ' + esc(f.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })) + ")</span>" : "") + "</h2>" +
      (r.titular ? '<p class="res-tit">' + esc(r.titular) + "</p>" : "") +
      '<ol class="res-claves">' + r.claves.map((c) => '<li' + (c.tuyo ? ' class="tuyo"' : "") + "><b>" + esc(c.titulo) + "</b>" + (c.tuyo ? ' <span class="s-base">te afecta</span>' : "") + "<p>" + esc(c.texto) + "</p>" +
        '<p class="meta">' + (c.empresas || []).map((e) => (e.isin ? '<a class="chip peq" href="#/empresa/' + esc(e.isin) + '">' + esc(e.nombre) + "</a>" : '<span class="chip peq">' + esc(e.nombre) + "</span>")).join(" ") +
        (c.fuentes || []).filter((x) => lnk(x.url)).map((x) => ' <a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.nombre) + " ↗</a>").join(" ·") + "</p></li>").join("") + "</ol>" +
      (r.proximos ? '<p class="res-prox"><b>En los próximos días:</b> ' + esc(r.proximos) + "</p>" : "") +
      '<p class="meta">Escrito por Claude a las ' + esc(f.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })) + " del " + esc(f.toLocaleDateString("es-ES")) +
      " a partir de las noticias filtradas de abajo y de sus fuentes. Es información, no una recomendación de inversión.</p></section>";
  }

  /* ---------- Lo más importante del mercado (2.000 mayores empresas) ---------- */
  const TIPO_NOT = { aviso: ["Aviso de beneficios", "t-mal"], operacion: ["Compra o fusión", "t-ev"], directivo: ["Cambio de directivos", "t-ev"], legal: ["Legal / regulatorio", "t-mal"],
    previsiones: ["Previsiones", "t-res"], dividendo: ["Dividendo / recompra", "t-div"], resultados: ["Resultados", "t-res"], rating: ["Recomendación", "t-ev"], movimiento: ["Gran movimiento", "t-ev"], noticia: ["Noticia", "t-ev"] };
  function cambioTxt(c) { return c == null ? "" : '<span class="' + (c >= 0 ? "pos" : "neg") + '">' + (c >= 0 ? "+" : "") + nf(c, 1) + " %</span>"; }
  function mercadoHTML(m) {
    if (!m) return "";
    const cuando = new Date(m.actualizado).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
    let h = '<section class="grupo"><h2>Lo más importante hoy en los mercados</h2>';
    if (!m.destacadas.length) h += '<p class="meta">Hoy no hay noticias destacadas de las grandes empresas.</p>';
    else h += '<ul class="ag-noticias">' + m.destacadas.slice(0, 20).map((n) => {
      const [tn, tc] = TIPO_NOT[n.tipo] || TIPO_NOT.movimiento;
      return '<li><div class="ag-cab"><span class="ag-tipo ' + tc + '">' + tn + '</span><a class="chip peq" href="#/empresa/' + esc(n.isin) + '">' + esc(n.empresa) + "</a>" + (n.base ? ' <span class="s-base">en tu base</span>' : "") +
        (n.cambio != null ? " " + cambioTxt(n.cambio) : "") + '<span class="meta">' + esc(n.medio) + " · " + esc(new Date(n.fecha).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + "</span></div>" +
        '<a class="ag-tit" href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.titulo) + " ↗</a>" + (n.resumen ? '<p class="ag-res">' + esc(n.resumen) + "</p>" : "") + "</li>";
    }).join("") + "</ul>";
    h += '<p class="meta">Filtradas automáticamente entre las ' + esc(nf(m.universo, 0)) + " mayores empresas del mundo y las de tu base: solo medios de referencia, y solo hechos importantes (avisos de beneficios, compras y fusiones, cambios de directivos, asuntos legales, previsiones, dividendos, resultados o movimientos de más del 5 %). " +
      "Ordenadas por importancia: tamaño de la empresa, gravedad del hecho y reacción de la bolsa. Actualizado el " + esc(cuando) + " (dos veces al día). Titulares en el idioma original.</p></section>";
    if (m.movimientos && m.movimientos.length) h += '<section class="grupo"><h2>Grandes movimientos de la última sesión</h2><div class="movs">' + m.movimientos.map((x) =>
      '<a class="mov" href="#/empresa/' + esc(x.isin) + '"><span>' + esc(x.empresa) + "</span>" + cambioTxt(x.cambio) + "</a>").join("") + '</div><p class="meta">Las mayores empresas del mundo (y las de tu base) que más se movieron en su última sesión, en su moneda.</p></section>';
    if (m.generales && m.generales.length) h += '<section class="grupo"><h2>Mercados en general</h2><ul class="ag-gen">' + m.generales.map((n) =>
      '<li><a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.titulo) + ' ↗</a> <span class="meta">' + esc(n.medio) + " · " + esc(new Date(n.fecha).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + "</span></li>").join("") + "</ul></section>";
    return h;
  }
  const REGION_ISIN = (isin) => { const p = isin.slice(0, 2); if (p === "US") return "us"; if (/^(ES|FR|DE|IT|NL|BE|PT|IE|AT|FI|GB|CH|SE|DK|NO|LU|PL|GR|CZ|HU|JE|GG|IM)$/.test(p)) return "eu"; if (/^(JP|CN|HK|KR|TW|IN|SG|AU|NZ|ID|TH|MY|PH|KY|BM)$/.test(p)) return "asia"; return "otros"; };
  function calendarioHTML(c) {
    if (!c || !c.eventos) return "";
    return '<section class="grupo" id="cal-global"><h2>Próximos resultados de grandes empresas</h2>' +
      '<div class="cal-filtros"><div class="g-rangos" id="cal-reg"><button data-r="todas" class="on">Todas</button><button data-r="base">Tu base</button><button data-r="eu">Europa</button><button data-r="us">EE. UU.</button><button data-r="asia">Asia y Pacífico</button><button data-r="otros">Otras</button></div>' +
      '<div class="g-rangos" id="cal-tam"><button data-t="6" class="on">Destacadas</button><button data-t="5">Todas las grandes</button></div>' +
      '<input id="cal-q" type="search" placeholder="Filtrar por nombre…"></div><div id="cal-lista"></div>' +
      '<p class="meta">Próximos 4 meses de las mayores empresas del mundo (unas 2.000) y las de tu base. «Destacadas»: las de tu base, las ~180 mayores del mundo y cualquiera de más de 50.000 M$ de capitalización que esté en el S&P 500, Nasdaq 100, Euro Stoxx 50, DAX, IBEX 35, Nikkei 225 o Hang Seng (p. ej. Adobe); «Todas las grandes»: las ~2.000. Fecha según Yahoo Finance: fuera de EE. UU. suele ser estimada hasta que la empresa la anuncia (en tus empresas la confirmo en la revisión semanal). Actualizado el ' +
      esc(new Date(c.actualizado).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })) + ".</p></section>";
  }
  function activarCalendario(c) {
    const cont = $("#cal-lista"); if (!cont || !c) return;
    let reg = "todas", tam = 6, q = "", CAP = {};
    // capitalización (USD) de las empresas de los grandes índices, del mapa de calor: para no dejar fuera a empresas como Adobe
    if (window.datosVivo) window.datosVivo("data/mapas.json").then((m) => {
      Object.values((m && m.indices) || {}).forEach((ix) => (ix.empresas || []).forEach((e) => { if (e[5]) CAP[e[5]] = Math.max(CAP[e[5]] || 0, e[3]); }));
      pinta();
    }).catch(() => {});
    const destacada = (x) => x.base || x.tam >= 6 || (CAP[x.isin] || 0) >= 5e10;
    const pinta = () => {
      const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
      const nq = norm(q);
      const xs = c.eventos.filter((x) => (reg === "todas" || (reg === "base" ? x.base : REGION_ISIN(x.isin) === reg)) && (reg === "base" || (tam >= 6 ? destacada(x) : x.base || x.tam >= tam)) && (!nq || norm(x.empresa).includes(nq)));
      if (!xs.length) { cont.innerHTML = '<p class="meta">Ninguna empresa con resultados en los próximos 4 meses con ese filtro.</p>'; return; }
      let mesAnt = "";
      cont.innerHTML = '<ol class="cal-lista">' + xs.slice(0, 250).map((x) => {
        const f = new Date(x.fecha + "T12:00:00Z"), dias = Math.round((f - hoy) / 864e5);
        const mes = f.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
        const cab = mes !== mesAnt ? '<li class="cal-mes">' + esc(mes) + "</li>" : ""; mesAnt = mes;
        return cab + '<li class="cal-it' + (x.base ? " base" : "") + '"><span class="cal-f"><b>' + f.getDate() + "</b> " + esc(f.toLocaleDateString("es-ES", { weekday: "short" })) + '</span><a href="#/empresa/' + esc(x.isin) + '">' + esc(x.empresa) + "</a>" +
          (x.base ? ' <span class="s-base">en tu base</span>' : "") + '<span class="cal-d">' + (dias === 0 ? "hoy" : dias === 1 ? "mañana" : "en " + dias + " días") + (x.hora === "bmo" ? " · antes de la apertura" : x.hora === "amc" ? " · tras el cierre" : "") + (x.confirmado ? " · confirmada" : (x.rango || x.discrepa) ? " · fecha aproximada" : (x.fuentes || []).length > 1 ? " · Yahoo y Finnhub coinciden" : "") + "</span></li>";
      }).join("") + "</ol>" + (xs.length > 250 ? '<p class="meta">Se muestran las 250 primeras; filtra por región o nombre para ver el resto.</p>' : "");
    };
    $("#cal-reg").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; reg = b.dataset.r; marcar("#cal-reg", b); pinta(); };
    $("#cal-tam").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; tam = +b.dataset.t; marcar("#cal-tam", b); pinta(); };
    $("#cal-q").oninput = (ev) => { q = ev.target.value; pinta(); };
    pinta();
  }
  async function proximaCita(e) {
    const el = $("#proxima-cita"); if (!el) return;
    const [ag, man] = await cargarAgenda();
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const x = eventosDe(ag, man).filter((v) => v.isin === e.isin && diaMes(v.fecha).obj >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    if (!x) return;
    el.hidden = false;
    el.innerHTML = "Próxima cita: <b>" + esc((TIPO_EV[x.tipo] || TIPO_EV.evento)[0]) + "</b> el " + esc(fechaLarga(x.fecha)) + (x.confirmado ? " (confirmado)" : x.tipo === "resultados" ? " (fecha según Yahoo)" : "") + ' · <a href="#/agenda/tuyas">Ver agenda ↗</a>';
  }

  /* ---------- Rutas ---------- */
  function ruta() {
    const h = location.hash || "#/";
    const m = h.match(/^#\/empresa\/([A-Za-z0-9]+)/);
    const vista = m ? "empresa" : h.startsWith("#/agenda") ? "agenda" : h.startsWith("#/guia") ? "guia" : h.startsWith("#/cartera") ? "cartera" : "inicio";
    document.querySelectorAll(".vista").forEach((v) => (v.hidden = v.id !== "v-" + vista));
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === vista));
    window.scrollTo(0, 0);
    if (vista === "inicio") portada();
    else if (vista === "empresa") empresa(m[1].toUpperCase());
    else if (vista === "guia") guia();
    else if (vista === "agenda") agenda();
    else if (vista === "cartera" && window.Cartera) window.Cartera.mostrar();
  }
  // utilidades que usa la página de la cartera (assets/cartera.js)
  window.APP = { esc, nf, aEUR, norm, pestanas, altoCab, cargarDatos, cargarFX, cargarIndice, buscarNombre, fechaES, get DB() { return DB; } };
  window.addEventListener("hashchange", ruta);
  aviso();
  ruta();
})();
