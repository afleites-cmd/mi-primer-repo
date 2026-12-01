/* =========================================================================
   Billetera Pro — app principal (inicio, movimientos, voz, comprobantes, resúmenes)
   CONFIGURACIÓN — datos de tu proyecto Supabase
   (Supabase → Settings → API → "Project URL" y "anon public" key)
   ========================================================================= */
const SUPABASE_URL = "https://zcqcrcyorairoxfalrpj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_B3ARHtZRVice2EaKkbNMkw_M2wp9hDn";
/* ========================================================================= */

const I = window.Interprete;
let sb = null;
let usuario = null;
let movimientos = [];
let mesActual = new Date(); mesActual.setDate(1);
let vista = "inicio";
let tipoCat = "Egreso";           // qué muestran las barras por categoría
let filtroMov = "todos", busqueda = "";
let mesComp = null;               // mes resaltado en la comparación
// Qué partes de la base ya están instaladas (se comprueba al entrar).
// moneda: existe la columna "moneda". usd: se puede guardar en dólares (con la columna, o
// si no está, anotándolo dentro de "origen", así no hace falta tocar la base).
const cap = { base: true, extras: false, grupos: false, moneda: false, usd: false };

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Sin decimales si el número es redondo; con dos si tiene centavos.
const dec = n => ({ minimumFractionDigits: Math.round(n * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
const fmt = n => { n = Number(n) || 0; return (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("es-AR", dec(n)); };
const numTxt = n => (n == null || isNaN(n)) ? "" : Number(n).toLocaleString("es-AR", dec(Number(n)));
// Moneda de un movimiento y formato según la moneda.
const mon = m => (m && (m.moneda === "USD" || (!m.moneda && /\|USD$/.test(m.origen || "")))) ? "USD" : "ARS";
// Anota la moneda en la fila que se va a guardar.
function ponerMoneda(fila, moneda, origen) {
  if (cap.moneda) fila.moneda = moneda;
  else if (cap.extras) fila.origen = String(origen || "manual").replace(/\|USD$/, "") + (moneda === "USD" ? "|USD" : "");
}
const fmtM = (n, moneda) => moneda === "USD"
  ? ((Number(n) || 0) < 0 ? "−" : "") + "US$ " + Math.abs(Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : fmt(n);
let monedaVista = "ARS";          // qué moneda muestran los totales y gráficos del inicio
const fmtV = n => fmtM(n, monedaVista);
const hayUSD = () => movimientos.some(m => mon(m) === "USD");
// "$1.000 y US$ 20" a partir de { ARS: 1000, USD: 20 }
const dosMonedas = t => [t.ARS ? fmt(t.ARS) : "", t.USD ? fmtM(t.USD, "USD") : ""].filter(Boolean).join(" y ") || fmt(0);
const hoyISO = () => I.isoDe(new Date());
const fechaDe = iso => new Date(iso + "T00:00:00");
const nombreMes = (d, largo) => d.toLocaleDateString("es-AR", largo ? { month: "long", year: "numeric" } : { month: "short" }).replace(".", "").replace(/^./, c => c.toUpperCase());

const ICONOS = {
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/></svg>',
  camara: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  tarjeta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg>',
  lapiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3ZM14.5 7.5l3 3"/></svg>'
};
const EMOJI_CAT = { "Comida": "🍽️", "Combustible": "⛽", "Vivienda": "🏠", "Transporte": "🚌", "Salud": "💊", "Servicios": "📱",
  "Compras": "🛍️", "Ocio": "🎉", "Educación": "📚", "Impuestos": "🧾", "Sueldos": "💼" };
const emojiDe = m => EMOJI_CAT[m.categoria] || (m.tipo === "Ingreso" ? "💰" : "💸");

// ---------------------------------------------------------------- Acciones
// Cada botón lleva data-a="nombre"; acá se busca la función con ese nombre.
const A = {};
document.addEventListener("click", e => {
  if (e.target.id === "velo") { cerrarHoja(); return; }
  const t = e.target.closest("[data-a]");
  if (t && A[t.dataset.a]) A[t.dataset.a](t, e);
});
document.addEventListener("input", e => { const t = e.target.closest("[data-i]"); if (t && A[t.dataset.i]) A[t.dataset.i](t, e); });
document.addEventListener("change", e => { const t = e.target.closest("[data-c]"); if (t && A[t.dataset.c]) A[t.dataset.c](t, e); });
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("velo").classList.contains("hidden")) cerrarHoja();
  if (e.key === "Enter" && e.target.dataset && e.target.dataset.enter && A[e.target.dataset.enter]) { e.preventDefault(); A[e.target.dataset.enter](e.target, e); }
});

let toastT = null;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), 2800);
}

// ------------------------------------------------------------ Hoja (modal)
function abrirHoja(titulo, html) {
  detenerEscucha();
  $("hoja").innerHTML = `<div class="asa"></div>
    <div class="hoja-head"><h2>${esc(titulo)}</h2><button class="cerrar" data-a="cerrarHoja" aria-label="Cerrar">✕</button></div>${html}`;
  $("velo").classList.remove("hidden");
  $("hoja").scrollTop = 0;
  document.body.style.overflow = "hidden";
}
function cerrarHoja() {
  detenerEscucha();
  $("velo").classList.add("hidden"); $("hoja").innerHTML = "";
  document.body.style.overflow = "";
}
A.cerrarHoja = cerrarHoja;

// ----------------------------------------------------------------- Arranque
window.addEventListener("load", async () => {
  if (!SUPABASE_URL || SUPABASE_URL.startsWith("PEGA_AQUI") || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.startsWith("PEGA_AQUI")) {
    $("config-warn").classList.remove("hidden"); return;
  }
  // Si llegó con un enlace de invitación, lo guardamos hasta que inicie sesión.
  const inv = new URLSearchParams(location.search).get("unirme");
  if (inv) { try { sessionStorage.setItem("bp-unirme", inv); } catch (e) {} history.replaceState(null, "", location.pathname); }

  sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const esRecuperacion = location.hash.includes("type=recovery");
  const { data: { session } } = await sb.auth.getSession();
  if (esRecuperacion) mostrarPantalla("recovery");
  else if (session) entrar(session.user);
  else mostrarPantalla("auth");

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { mostrarPantalla("recovery"); return; }
    if (session) { if (!usuario || usuario.id !== session.user.id) entrar(session.user); }
    else { usuario = null; mostrarPantalla("auth"); }
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
});

function mostrarPantalla(cual) {
  ["auth", "recovery", "app"].forEach(id => $(id).classList.toggle("hidden", id !== cual));
}

async function entrar(user) {
  usuario = user;
  mostrarPantalla("app");
  $("vista").innerHTML = `<div class="vacio" style="padding-top:30vh">Cargando…</div>`;
  await comprobarBase();
  await Promise.all([cap.base ? cargarMovimientos(true) : null, cap.grupos ? cargarGrupos(true) : null]);
  render();
  let inv = null;
  try { inv = sessionStorage.getItem("bp-unirme"); sessionStorage.removeItem("bp-unirme"); } catch (e) {}
  if (inv) { vista = "grupos"; render(); if (cap.grupos) abrirUnirme(inv); }
}

// Comprueba si ya se corrió la actualización del SQL (comprobantes y grupos).
async function comprobarBase() {
  const [a, b, c, d] = await Promise.all([
    sb.from("movimientos").select("origen,comprobante").limit(1),
    sb.from("grupos").select("id").limit(1),
    sb.from("movimientos").select("id").limit(1),
    sb.from("movimientos").select("moneda").limit(1)
  ]);
  cap.extras = !a.error; cap.grupos = !b.error; cap.moneda = !d.error; cap.usd = cap.moneda || cap.extras;
  // Base recién creada: todavía no existe ni la tabla principal.
  cap.base = !c.error || /Failed to fetch|NetworkError|Load failed/i.test(c.error.message || "");
  cap.detalle = c.error ? (c.error.message || "") + (c.error.code ? " [" + c.error.code + "]" : "") : "";
}

// ------------------------------------------------------- Login / registro
let modoAuth = "login";
A.tabAuth = t => {
  modoAuth = t.dataset.modo;
  $("tab-login").classList.toggle("on", modoAuth === "login");
  $("tab-signup").classList.toggle("on", modoAuth === "signup");
  $("auth-submit").textContent = modoAuth === "login" ? "Entrar" : "Crear cuenta";
  $("auth-error").textContent = ""; $("auth-ok").textContent = "";
};
A.enviarAuth = async () => {
  const email = $("auth-email").value.trim(), pass = $("auth-pass").value;
  $("auth-error").textContent = ""; $("auth-ok").textContent = "";
  if (!email || !pass) { $("auth-error").textContent = "Completá correo y contraseña."; return; }
  const btn = $("auth-submit"); btn.disabled = true; btn.textContent = "Procesando…";
  try {
    if (modoAuth === "login") {
      const { error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
    } else {
      const { data, error } = await sb.auth.signUp({ email, password: pass });
      if (error) throw error;
      if (!data.session) {
        A.tabAuth({ dataset: { modo: "login" } });
        $("auth-ok").textContent = "Cuenta creada. Revisá tu correo para confirmarla y después iniciá sesión.";
      }
    }
  } catch (e) { $("auth-error").textContent = traducirError(e.message); }
  finally { btn.disabled = false; btn.textContent = modoAuth === "login" ? "Entrar" : "Crear cuenta"; }
};
function traducirError(msg) {
  if (!msg) return "Ocurrió un error.";
  if (/Invalid login credentials/i.test(msg)) return "Correo o contraseña incorrectos.";
  if (/already registered/i.test(msg)) return "Ese correo ya está registrado.";
  if (/at least 6/i.test(msg)) return "La contraseña debe tener al menos 6 caracteres.";
  if (/valid email/i.test(msg)) return "El correo no es válido.";
  if (/Failed to fetch|NetworkError|Load failed|FetchEvent|response is null/i.test(msg))
    return "No se pudo conectar con la base de datos. Revisá tu internet; si sigue igual, entrá a supabase.com y fijate si el proyecto quedó en pausa (botón «Restore project»).";
  return msg;
}
A.recuperarPassword = async () => {
  const email = $("auth-email").value.trim();
  $("auth-error").textContent = ""; $("auth-ok").textContent = "";
  if (!email) { $("auth-error").textContent = "Escribí tu correo arriba y volvé a tocar este botón."; return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] });
  if (error) { $("auth-error").textContent = traducirError(error.message); return; }
  $("auth-ok").textContent = "Te enviamos un correo para restablecer la contraseña (mirá también en spam).";
};
A.guardarNuevaPassword = async () => {
  const pass = $("rec-pass").value;
  $("rec-error").textContent = ""; $("rec-ok").textContent = "";
  if (!pass || pass.length < 6) { $("rec-error").textContent = "La contraseña debe tener al menos 6 caracteres."; return; }
  const { error } = await sb.auth.updateUser({ password: pass });
  if (error) { $("rec-error").textContent = traducirError(error.message); return; }
  history.replaceState(null, "", location.pathname);
  const { data: { user } } = await sb.auth.getUser();
  entrar(user);
};
A.cerrarSesion = async () => { await sb.auth.signOut(); movimientos = []; usuario = null; vista = "inicio"; };

// -------------------------------------------------------------------- Datos
async function cargarMovimientos(sinRender) {
  const { data, error } = await sb.from("movimientos").select("*")
    .order("fecha", { ascending: false }).order("created_at", { ascending: false });
  if (error) { toast("No se pudieron cargar los movimientos: " + traducirError(error.message)); return; }
  movimientos = data || [];
  if (!sinRender) render();
}
const mismoMes = (iso, d) => { const f = fechaDe(iso); d = d || mesActual; return f.getFullYear() === d.getFullYear() && f.getMonth() === d.getMonth(); };
const delMes = () => movimientos.filter(m => mismoMes(m.fecha));
function categorias() {
  const usadas = movimientos.map(m => m.categoria).filter(Boolean);
  const base = I.CATEGORIAS_BASE.filter(c => c !== "Otros");
  return [...new Set([...base, ...usadas.filter(c => c !== "Otros")])].sort((a, b) => a.localeCompare(b, "es")).concat("Otros");
}
const optsCat = sel => categorias().map(c => `<option${c === sel ? " selected" : ""}>${esc(c)}</option>`).join("");

// ------------------------------------------------------------------- Vistas
A.ir = t => { vista = t.dataset.v; if (t.dataset.g) grupoId = t.dataset.g; render(); window.scrollTo(0, 0); };
A.mes = t => { mesActual.setMonth(mesActual.getMonth() + Number(t.dataset.d)); mesComp = null; render(); };

function render() {
  const v = { inicio: vistaInicio, movs: vistaMovs, grupos: vistaGrupos, grupo: vistaGrupo, mas: vistaMas }[vista] || vistaInicio;
  $("vista").innerHTML = cap.base ? v()
    : `<header class="top"><h1>Billetera</h1></header>${tarjetaBase("la app")}
       <div class="acciones-fila"><button class="btn sec" data-a="cerrarSesion">Cerrar sesión</button></div>`;
  ["inicio", "movs", "grupos", "mas"].forEach(n => $("nav-" + n).classList.toggle("on", vista === n || (n === "grupos" && vista === "grupo")));
}
const selectorMes = () => `<div class="mes">
  <button data-a="mes" data-d="-1" aria-label="Mes anterior">‹</button><span>${esc(nombreMes(mesActual, true))}</span>
  <button data-a="mes" data-d="1" aria-label="Mes siguiente">›</button></div>`;

function filaMov(m) {
  const ing = m.tipo === "Ingreso";
  return `<button class="item" data-a="editarMov" data-id="${esc(m.id)}">
    <span class="ico">${emojiDe(m)}</span>
    <span class="txt"><b>${esc(m.descripcion || m.categoria || "Sin descripción")}</b>
      <small>${esc(m.categoria || "Otros")}${m.comprobante ? " · 📎" : ""}</small></span>
    <span class="monto num ${ing ? "pos" : ""}">${ing ? "+" : "−"}${fmtM(m.monto, mon(m))}</span></button>`;
}

// ---- Inicio
function vistaInicio() {
  const lista = delMes();
  let ing = 0, egr = 0; const tot = {};
  if (monedaVista === "USD" && !hayUSD()) monedaVista = "ARS";
  lista.filter(m => mon(m) === monedaVista).forEach(m => {
    const v = parseFloat(m.monto) || 0;
    if (m.tipo === "Ingreso") ing += v; else egr += v;
    if (m.tipo === tipoCat) { const c = m.categoria || "Otros"; tot[c] = (tot[c] || 0) + v; }
  });
  return `<header class="top"><h1>Billetera</h1>${selectorMes()}</header>
    ${hayUSD() ? `<div class="seg" style="margin-top:12px">
      <button class="${monedaVista === "ARS" ? "on" : ""}" data-a="monedaVista" data-m="ARS">$ Pesos</button>
      <button class="${monedaVista === "USD" ? "on" : ""}" data-a="monedaVista" data-m="USD">US$ Dólares</button></div>` : ""}
    <section class="hero">
      <div class="lbl">Balance del mes${monedaVista === "USD" ? " en dólares" : ""}</div>
      <div class="balance num">${fmtV(ing - egr)}</div>
      <div class="dos">
        <div><span class="lbl">↑ Ingresos</span><b class="num">${fmtV(ing)}</b></div>
        <div><span class="lbl">↓ Egresos</span><b class="num">${fmtV(egr)}</b></div>
      </div>
    </section>
    <div class="rapidas">
      <button class="rapida" data-a="abrirVoz"><i>${ICONOS.mic}</i>Dictar</button>
      <button class="rapida" data-a="cargarComprobante"><i>${ICONOS.camara}</i>Comprobante</button>
      <button class="rapida" data-a="cargarResumen"><i>${ICONOS.tarjeta}</i>Resumen</button>
      <button class="rapida" data-a="nuevoMov"><i>${ICONOS.lapiz}</i>A mano</button>
    </div>
    <section class="card">
      <div class="card-head"><h3>Por categoría</h3>
        <div class="seg" style="width:190px">
          <button class="${tipoCat === "Egreso" ? "on" : ""}" data-a="tipoCat" data-t="Egreso">Egresos</button>
          <button class="${tipoCat === "Ingreso" ? "on" : ""}" data-a="tipoCat" data-t="Ingreso">Ingresos</button>
        </div></div>
      ${barrasCategoria(tot)}
    </section>
    <section class="card comp">
      <div class="card-head"><h3>Últimos 6 meses</h3>
        <div class="leyenda"><span><i style="background:var(--serie-1)"></i>Ingresos</span><span><i style="background:var(--serie-2)"></i>Egresos</span></div></div>
      ${graficoMeses()}
    </section>
    <section class="card">
      <div class="card-head"><h3>Últimos movimientos</h3>
        ${lista.length ? `<button class="btn chico sec" data-a="ir" data-v="movs">Ver todos</button>` : ""}</div>
      <div class="lista">${lista.length ? lista.slice(0, 5).map(filaMov).join("")
        : `<div class="vacio">Todavía no cargaste nada este mes.<br>Tocá <b>Dictar</b> y decí, por ejemplo, «gasté 15 mil en nafta».</div>`}</div>
    </section>`;
}
A.monedaVista = t => { monedaVista = t.dataset.m; render(); };
A.tipoCat = t => { tipoCat = t.dataset.t; render(); };

// Barras horizontales ordenadas de mayor a menor (una sola serie, un solo color).
function barrasCategoria(tot) {
  let cats = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
  const total = cats.reduce((s, c) => s + tot[c], 0);
  if (total <= 0) return `<div class="vacio">Sin ${tipoCat === "Ingreso" ? "ingresos" : "egresos"} este mes.</div>`;
  let filas = cats.map(c => ({ c, v: tot[c] }));
  if (filas.length > 7) {
    const resto = filas.slice(6).reduce((s, f) => s + f.v, 0);
    filas = filas.slice(0, 6).concat({ c: `Otras (${cats.length - 6})`, v: resto });
  }
  const max = Math.max(...filas.map(f => f.v));
  return filas.map(f => `<div class="cat-fila">
      <span class="nom">${esc(f.c)}</span>
      <span class="val num"><b>${fmtV(f.v)}</b> · ${Math.round(f.v / total * 100)}%</span>
      <span class="pista"><i style="width:${(f.v / max * 100).toFixed(1)}%"></i></span></div>`).join("");
}

// Columnas agrupadas: ingresos y egresos de los últimos 6 meses.
function graficoMeses() {
  const meses = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(mesActual); d.setMonth(d.getMonth() - i); meses.push(d); }
  const datos = meses.map(d => {
    let ing = 0, egr = 0;
    movimientos.forEach(m => { if (mon(m) === monedaVista && mismoMes(m.fecha, d)) { const v = parseFloat(m.monto) || 0; if (m.tipo === "Ingreso") ing += v; else egr += v; } });
    return { d, ing, egr };
  });
  const max = Math.max(1, ...datos.flatMap(x => [x.ing, x.egr]));
  const W = 340, base = 132, alto = 116, gW = W / 6, bW = 16, gap = 2;
  const sel = mesComp == null ? 5 : mesComp;
  // Barra con la punta de arriba redondeada (4px) y apoyada en la línea de base.
  const barra = (x, h, color) => {
    if (h < 0.5) return "";
    const r = Math.min(4, h), y = base - h;
    return `<path d="M${x},${base}V${y + r}a${r},${r} 0 0 1 ${r},-${r}h${bW - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${base}Z" fill="${color}"/>`;
  };
  let svg = "";
  datos.forEach((x, i) => {
    const cx = i * gW + gW / 2;
    svg += `<g opacity="${i === sel ? 1 : .55}">${barra(cx - bW - gap / 2, x.ing / max * alto, "var(--serie-1)")}${barra(cx + gap / 2, x.egr / max * alto, "var(--serie-2)")}</g>
      <text x="${cx}" y="${base + 17}" text-anchor="middle" font-size="11" fill="var(--ink-2)" font-weight="${i === sel ? 700 : 400}">${esc(nombreMes(x.d))}</text>
      <rect x="${i * gW}" y="0" width="${gW}" height="${base + 24}" fill="transparent" data-a="mesComp" data-n="${i}" style="cursor:pointer"><title>${esc(nombreMes(x.d, true))}: ingresos ${fmtV(x.ing)}, egresos ${fmtV(x.egr)}</title></rect>`;
  });
  const s = datos[sel];
  return `<svg viewBox="0 0 ${W} ${base + 24}" role="img" aria-label="Ingresos y egresos de los últimos 6 meses">
      <line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="var(--line)"/>${svg}</svg>
    <div class="lectura num"><b>${esc(nombreMes(s.d, true))}</b> · Ingresos ${fmtV(s.ing)} · Egresos ${fmtV(s.egr)} · Balance ${fmtV(s.ing - s.egr)}</div>`;
}
A.mesComp = t => { mesComp = Number(t.dataset.n); render(); };

// ---- Movimientos
function vistaMovs() {
  return `<header class="top"><h1>Movimientos</h1>${selectorMes()}</header>
    <input class="buscar" type="search" placeholder="Buscar por descripción o categoría" value="${esc(busqueda)}" data-i="buscar">
    <div class="seg" style="margin-top:10px">
      ${[["todos", "Todos"], ["Egreso", "Egresos"], ["Ingreso", "Ingresos"]].map(([k, l]) => `<button class="${filtroMov === k ? "on" : ""}" data-a="filtroMov" data-f="${k}">${l}</button>`).join("")}
    </div>
    <section class="card" id="lista-movs">${listaMovs()}</section>`;
}
function listaMovs() {
  const q = I.norm(busqueda.trim());
  const lista = delMes().filter(m => (filtroMov === "todos" || m.tipo === filtroMov) &&
    (!q || I.norm((m.descripcion || "") + " " + (m.categoria || "")).includes(q)));
  if (!lista.length) return `<div class="vacio">No hay movimientos para mostrar.</div>`;
  let html = "", dia = "";
  const neto = { ARS: 0, USD: 0 };
  lista.forEach(m => {
    neto[mon(m)] += (m.tipo === "Ingreso" ? 1 : -1) * (parseFloat(m.monto) || 0);
    if (m.fecha !== dia) {
      dia = m.fecha;
      html += `<div class="dia">${esc(fechaDe(dia).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "short" }))}</div>`;
    }
    html += filaMov(m);
  });
  return `<div class="muted">${lista.length} movimiento${lista.length === 1 ? "" : "s"} · neto <b class="num">${fmt(neto.ARS)}${neto.USD ? " y " + fmtM(neto.USD, "USD") : ""}</b></div><div class="lista">${html}</div>`;
}
A.buscar = t => { busqueda = t.value; $("lista-movs").innerHTML = listaMovs(); };
A.filtroMov = t => { filtroMov = t.dataset.f; render(); };

// ---- Cuenta
function tarjetaBase(falta) {
  const ref = (SUPABASE_URL.match(/https:\/\/([^.]+)\./) || [])[1] || "";
  return `<section class="card"><h3>Falta un paso para activar ${esc(falta)}</h3>
    <div class="aviso-box" style="margin-top:10px">Hay que actualizar la base de datos una sola vez (no borra nada):
      <ol><li>Tocá <b>Copiar SQL</b>.</li><li>Abrí el editor de Supabase, pegalo y tocá <b>Run</b>.</li><li>Volvé y tocá <b>Ya lo hice</b>.</li></ol></div>
    <div class="acciones-fila col">
      <button class="btn" data-a="copiarSQL">Copiar SQL</button>
      <a class="btn sec" target="_blank" rel="noopener" href="https://supabase.com/dashboard/project/${esc(ref)}/sql/new">Abrir editor de Supabase</a>
      <button class="btn fantasma" data-a="recomprobar">Ya lo hice</button>
    </div>${!cap.base && cap.detalle ? `<p class="muted" style="margin-top:10px;word-break:break-word">Respuesta de la base: ${esc(cap.detalle)}</p>` : ""}</section>`;
}
A.copiarSQL = async t => {
  try {
    const txt = await (await fetch("supabase-setup.sql", { cache: "no-store" })).text();
    await navigator.clipboard.writeText(txt);
    toast("SQL copiado. Pegalo en el editor de Supabase.");
  } catch (e) { toast("No se pudo copiar. Abrí el archivo supabase-setup.sql del proyecto."); }
};
A.recomprobar = async () => {
  await comprobarBase();
  if (cap.base) await cargarMovimientos(true);
  if (cap.grupos) await cargarGrupos(true);
  render();
  toast(cap.base && cap.extras && cap.grupos ? "¡Listo! Ya está todo activado." : "Todavía no veo los cambios en la base.");
};
function vistaMas() {
  return `<header class="top"><h1>Cuenta</h1></header>
    <section class="card"><div class="muted">Sesión iniciada como</div><b>${esc(usuario.email)}</b>
      <div class="acciones-fila"><button class="btn sec" data-a="cerrarSesion">Cerrar sesión</button></div></section>
    <section class="card"><h3>Exportar a Excel</h3>
      <p class="muted" style="margin-top:4px">Descargá tus movimientos de ${esc(nombreMes(mesActual, true))} o de todo ${mesActual.getFullYear()}.</p>
      <div class="acciones-fila col">
        <button class="btn sec" data-a="exportarMes">Exportar el mes</button>
        <button class="btn sec" data-a="exportarAnio">Exportar el año</button>
      </div></section>
    ${(!cap.extras || !cap.grupos) ? tarjetaBase(!cap.grupos ? "los grupos y los comprobantes adjuntos" : "los comprobantes adjuntos") : ""}`;
}

// --------------------------------------------------- Formulario de movimiento
let fm = null;
function abrirMov(datos) {
  fm = Object.assign({ id: null, tipo: "Egreso", monto: null, descripcion: "", categoria: "Otros", fecha: hoyISO(),
    origen: "manual", archivo: null, comprobante: null, aviso: "", moneda: "ARS" }, datos);
  fm.moneda = fm.moneda === "USD" ? "USD" : "ARS";
  const cats = categorias();
  if (!cats.includes(fm.categoria)) fm.categoria = "Otros";
  abrirHoja(fm.id ? "Editar movimiento" : "Nuevo movimiento", `
    ${fm.aviso ? `<div class="entendi">${fm.aviso}</div>` : ""}
    <div class="seg" style="margin-top:12px" id="fm-tipo">
      <button class="${fm.tipo === "Egreso" ? "on" : ""}" data-a="fmTipo" data-t="Egreso">Egreso</button>
      <button class="${fm.tipo === "Ingreso" ? "on" : ""}" data-a="fmTipo" data-t="Ingreso">Ingreso</button>
    </div>
    ${cap.usd ? `<div class="seg" style="margin-top:8px" id="fm-moneda">
      <button class="${fm.moneda === "ARS" ? "on" : ""}" data-a="fmMoneda" data-m="ARS">$ Pesos</button>
      <button class="${fm.moneda === "USD" ? "on" : ""}" data-a="fmMoneda" data-m="USD">US$ Dólares</button></div>` : ""}
    <label class="campo"><span>Monto</span>
      <input class="monto-grande num" id="fm-monto" inputmode="decimal" placeholder="$ 0" value="${esc(numTxt(fm.monto))}" autocomplete="off"></label>
    <label class="campo"><span>Descripción</span>
      <div class="con-mic"><input id="fm-desc" value="${esc(fm.descripcion)}" placeholder="¿En qué fue?" maxlength="120">
      ${SR ? `<button class="mic-mini" data-a="micMov" aria-label="Dictar">${ICONOS.mic}</button>` : ""}</div></label>
    <div class="fila2">
      <label class="campo"><span>Categoría</span>
        <select id="fm-cat" data-c="fmCat">${optsCat(fm.categoria)}<option value="__nueva">+ Nueva categoría…</option></select></label>
      <label class="campo"><span>Fecha</span><input type="date" id="fm-fecha" value="${esc(fm.fecha)}"></label>
    </div>
    <input id="fm-cat-nueva" class="hidden" style="margin-top:10px" placeholder="Nombre de la nueva categoría" maxlength="30">
    <div id="fm-adjunto" style="margin-top:14px">${htmlAdjunto()}</div>
    <div id="fm-error" class="error"></div>
    <div class="acciones-fila col">
      <button class="btn" id="fm-guardar" data-a="guardarMov">${fm.id ? "Guardar cambios" : "Guardar"}</button>
      ${fm.id ? `<button class="btn peligro" data-a="eliminarMov">Eliminar movimiento</button>` : ""}
    </div>`);
}
function htmlAdjunto() {
  if (fm.archivo) return `<span class="chip quitar on" data-a="fmQuitarAdj">📎 ${esc(fm.archivo.name || "Comprobante")}</span>
    ${cap.extras ? "" : `<div class="muted" style="margin-top:6px">El comprobante no se va a guardar hasta que actives los adjuntos (pestaña Cuenta).</div>`}`;
  if (fm.comprobante) return `<div id="fm-ver"><button class="btn sec chico" data-a="verComprobante">📎 Ver comprobante</button>
    <button class="btn peligro chico" data-a="fmQuitarAdj">Quitar</button></div>`;
  return cap.extras ? `<button class="btn sec chico" data-a="fmAdjuntar">📎 Adjuntar comprobante</button>` : "";
}
A.nuevoMov = () => abrirMov({});
A.editarMov = t => { const m = movimientos.find(x => String(x.id) === t.dataset.id); if (m) abrirMov({ ...m, moneda: mon(m), monto: parseFloat(m.monto), descripcion: m.descripcion || "", categoria: m.categoria || "Otros" }); };
A.fmTipo = t => { fm.tipo = t.dataset.t; [...$("fm-tipo").children].forEach(b => b.classList.toggle("on", b === t)); };
A.fmMoneda = t => { fm.moneda = t.dataset.m; [...$("fm-moneda").children].forEach(b => b.classList.toggle("on", b === t)); };
A.fmCat = t => { $("fm-cat-nueva").classList.toggle("hidden", t.value !== "__nueva"); if (t.value === "__nueva") $("fm-cat-nueva").focus(); };
A.fmAdjuntar = async () => { const f = await elegirArchivo("image/*,application/pdf"); if (f) { fm.archivo = f; $("fm-adjunto").innerHTML = htmlAdjunto(); } };
A.fmQuitarAdj = () => { if (fm.comprobante) fm.quitarComprobante = fm.comprobante; fm.archivo = null; fm.comprobante = null; $("fm-adjunto").innerHTML = htmlAdjunto(); };
A.verComprobante = async () => {
  const { data, error } = await sb.storage.from("comprobantes").createSignedUrl(fm.comprobante, 600);
  if (error || !data) { toast("No se pudo abrir el comprobante."); return; }
  $("fm-ver").innerHTML = /\.pdf$/i.test(fm.comprobante)
    ? `<a class="btn sec" target="_blank" rel="noopener" href="${esc(data.signedUrl)}">Abrir PDF</a>`
    : `<a target="_blank" rel="noopener" href="${esc(data.signedUrl)}"><img src="${esc(data.signedUrl)}" alt="Comprobante" style="width:100%;border-radius:14px"></a>`;
};

function elegirArchivo(accept) {
  return new Promise(res => {
    const inp = $("archivo"); inp.accept = accept; inp.value = "";
    inp.onchange = () => res(inp.files[0] || null);
    inp.click();
  });
}
// Achica las fotos antes de subirlas o leerlas (las del celular pesan varios MB).
function achicarImagen(file, maxLado) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxLado / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error("No se pudo procesar la imagen")), "image/jpeg", 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("No se pudo abrir la imagen")); };
    img.src = url;
  });
}
async function subirComprobante(file) {
  const esPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  if (esPdf && file.size > 10 * 1024 * 1024) throw new Error("El PDF pesa más de 10 MB.");
  const cuerpo = esPdf ? file : await achicarImagen(file, 1600);
  const ruta = `${usuario.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${esPdf ? "pdf" : "jpg"}`;
  const { error } = await sb.storage.from("comprobantes").upload(ruta, cuerpo, { contentType: esPdf ? "application/pdf" : "image/jpeg" });
  if (error) throw error;
  return ruta;
}

A.guardarMov = async () => {
  const monto = I.parseMonto($("fm-monto").value);
  let cat = $("fm-cat").value;
  if (cat === "__nueva") cat = $("fm-cat-nueva").value.trim() || "Otros";
  const fecha = $("fm-fecha").value, desc = $("fm-desc").value.trim();
  const err = $("fm-error"); err.textContent = "";
  if (isNaN(monto) || monto <= 0) { err.textContent = "Ingresá un monto válido."; $("fm-monto").focus(); return; }
  if (!fecha) { err.textContent = "Elegí una fecha."; return; }
  const btn = $("fm-guardar"); btn.disabled = true; btn.textContent = "Guardando…";
  const datos = { tipo: fm.tipo, descripcion: desc, monto, categoria: cat, fecha };
  if (!cap.usd && fm.moneda === "USD") { btn.disabled = false; btn.textContent = "Guardar"; err.textContent = "Para guardar en dólares falta actualizar la base (pestaña Cuenta)."; return; }
  let avisoAdj = "";
  if (cap.extras) {
    if (!fm.id) datos.origen = fm.origen;
    datos.comprobante = fm.comprobante || null;
    if (fm.archivo) {
      try { datos.comprobante = await subirComprobante(fm.archivo); }
      catch (e) { avisoAdj = " (el comprobante no se pudo adjuntar)"; }
    }
  }
  ponerMoneda(datos, fm.moneda, fm.origen);
  const { error } = fm.id ? await sb.from("movimientos").update(datos).eq("id", fm.id) : await sb.from("movimientos").insert(datos);
  if (error) { btn.disabled = false; btn.textContent = "Guardar"; err.textContent = "No se pudo guardar: " + traducirError(error.message); return; }
  if (fm.quitarComprobante && cap.extras) sb.storage.from("comprobantes").remove([fm.quitarComprobante]);
  cerrarHoja();
  mesActual = fechaDe(fecha); mesActual.setDate(1); mesComp = null;
  if (cap.usd) monedaVista = fm.moneda;
  await cargarMovimientos();
  toast("Guardado" + avisoAdj);
};
A.eliminarMov = async () => {
  if (!confirm("¿Eliminar este movimiento?")) return;
  const { error } = await sb.from("movimientos").delete().eq("id", fm.id);
  if (error) { toast("No se pudo eliminar: " + traducirError(error.message)); return; }
  if (fm.comprobante && cap.extras) sb.storage.from("comprobantes").remove([fm.comprobante]);
  cerrarHoja(); await cargarMovimientos(); toast("Movimiento eliminado");
};

// -------------------------------------------------------- Botón "+" (cargar)
A.abrirCargar = () => {
  if (vista === "grupo") { abrirGasto(); return; }
  abrirHoja("¿Cómo querés cargar?", `<div class="opciones">
    <button class="opcion" data-a="abrirVoz"><i>${ICONOS.mic}</i><span><b>Dictar</b><small>Decí «gasté 15 mil en nafta ayer»</small></span></button>
    <button class="opcion" data-a="cargarComprobante"><i>${ICONOS.camara}</i><span><b>Comprobante</b><small>Foto o PDF de un ticket o transferencia</small></span></button>
    <button class="opcion" data-a="cargarResumen"><i>${ICONOS.tarjeta}</i><span><b>Resumen de tarjeta</b><small>Subí el PDF y elegí qué consumos cargar</small></span></button>
    <button class="opcion" data-a="nuevoMov"><i>${ICONOS.lapiz}</i><span><b>A mano</b><small>Completar el formulario</small></span></button>
  </div>`);
};

// ----------------------------------------------------------------------- Voz
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function detenerEscucha() { if (rec) { try { rec.onend = null; rec.abort(); } catch (e) {} rec = null; } }
// Escucha una frase. cb.parcial(texto) mientras habla, cb.fin(textoFinal, error) al terminar.
function escuchar(cb) {
  detenerEscucha();
  const r = new SR(); rec = r;
  r.lang = "es-AR"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let final = "", error = "";
  r.onresult = e => {
    const todos = [...e.results];
    final = todos.filter(x => x.isFinal).map(x => x[0].transcript).join(" ");
    const parcial = todos.filter(x => !x.isFinal).map(x => x[0].transcript).join(" ");
    cb.parcial && cb.parcial((final + " " + parcial).trim());
  };
  r.onerror = e => { error = e.error; };
  r.onend = () => { if (rec === r) rec = null; cb.fin(final.trim(), error); };
  try { r.start(); } catch (e) { rec = null; cb.fin("", "start"); }
}
const errorVoz = e => e === "not-allowed" || e === "service-not-allowed" ? "Permití el uso del micrófono para poder dictar."
  : e === "no-speech" ? "No escuché nada. Tocá el micrófono y probá de nuevo."
  : e === "network" ? "El dictado necesita conexión a internet." : "No pude escucharte. Probá de nuevo o escribilo.";

A.abrirVoz = () => {
  abrirHoja("Decime qué cargar", `
    <p class="muted">Por ejemplo: «gasté 15 mil en nafta ayer», «cobré el sueldo, un millón doscientos» o varios juntos:
      «8 mil en la verdulería y 3 mil de estacionamiento».</p>
    ${SR ? `<div class="mic-zona"><button class="mic" id="mic" data-a="micToggle" aria-label="Hablar">${ICONOS.mic}</button>
      <div class="muted" id="voz-estado" style="margin-top:10px">Tocá el micrófono y hablá</div></div>`
      : `<div class="aviso-box" style="margin-top:12px">Este navegador no permite dictar desde la app. Tocá el cuadro de abajo y usá el micrófono del teclado: funciona igual.</div>`}
    <textarea id="voz-texto" style="margin-top:12px" placeholder="…o escribilo acá" data-enter="interpretar"></textarea>
    <div id="voz-error" class="error"></div>
    <button class="btn" data-a="interpretar">Interpretar</button>`);
  if (SR) A.micToggle();
};
A.micToggle = () => {
  const b = $("mic"); if (!b) return;
  if (rec) { rec.stop(); return; }
  b.classList.add("on"); $("voz-estado").textContent = "Escuchando…"; $("voz-error").textContent = "";
  escuchar({
    parcial: t => { if ($("voz-texto")) $("voz-texto").value = t; },
    fin: (t, err) => {
      if (!$("mic")) return;
      $("mic").classList.remove("on");
      $("voz-estado").textContent = "Tocá el micrófono y hablá";
      if (t) { $("voz-texto").value = t; A.interpretar(); }
      else if (err && err !== "aborted") $("voz-error").textContent = errorVoz(err);
    }
  });
};
A.interpretar = () => {
  const texto = $("voz-texto").value.trim();
  if (!texto) { $("voz-error").textContent = "Decí o escribí qué querés cargar."; return; }
  const items = I.interpretarFrase(texto, { categorias: categorias() });
  if (!items.length) { $("voz-error").textContent = "No encontré un monto en «" + texto + "». Probá de nuevo diciendo cuánto fue."; return; }
  const aviso = `Entendí: «${esc(texto)}»`;
  if (items.length === 1) abrirMov({ ...items[0], origen: "voz", aviso });
  else abrirRevision(items.map(x => ({ ...x, incluir: true, nota: "" })), { origen: "voz", titulo: "Revisá lo que entendí", aviso });
};
// Micrófono chico dentro del formulario: completa todo lo que entienda.
A.micMov = t => {
  if (rec) { rec.stop(); return; }
  t.classList.add("on");
  escuchar({
    parcial: x => { if ($("fm-desc")) $("fm-desc").value = x; },
    fin: (x, err) => {
      t.classList.remove("on");
      if (!x) { if (err && err !== "aborted") toast(errorVoz(err)); return; }
      const r = I.interpretarUna(x, { categorias: categorias() });
      if (!r) { $("fm-desc").value = x.charAt(0).toUpperCase() + x.slice(1); return; }
      $("fm-desc").value = r.descripcion; $("fm-monto").value = numTxt(r.monto); $("fm-fecha").value = r.fecha;
      if ([...$("fm-cat").options].some(o => o.value === r.categoria)) $("fm-cat").value = r.categoria;
      const b = [...$("fm-tipo").children].find(b => b.dataset.t === r.tipo); if (b) A.fmTipo(b);
      const bm = $("fm-moneda") && [...$("fm-moneda").children].find(b => b.dataset.m === r.moneda); if (bm) A.fmMoneda(bm);
    }
  });
};

// ------------------------------------------------- Leer archivos (OCR y PDF)
const CDN_TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const CDN_PDF = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/";
const scripts = {};
function cargarScript(src) {
  return scripts[src] || (scripts[src] = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = src; s.onload = res;
    s.onerror = () => { delete scripts[src]; rej(new Error("No se pudo descargar el lector. Revisá tu conexión.")); };
    document.head.appendChild(s);
  }));
}
function hojaProgreso(titulo) {
  abrirHoja(titulo, `<div class="progreso"><i id="prog-barra"></i></div><div class="muted" id="prog-txt">Preparando…</div>
    <p class="muted" style="margin-top:14px">La lectura se hace en tu teléfono: el archivo no se envía a ningún servicio externo. La primera vez puede tardar un poco más.</p>`);
}
function progreso(frac, txt) {
  if ($("prog-barra")) $("prog-barra").style.width = Math.max(5, Math.min(100, frac * 100)) + "%";
  if (txt && $("prog-txt")) $("prog-txt").textContent = txt;
}
async function ocr(imagen, desde, hasta) {
  await cargarScript(CDN_TESS);
  const r = await Tesseract.recognize(imagen, "spa", { logger: m => {
    if (m.status === "recognizing text") progreso(desde + (hasta - desde) * m.progress, "Leyendo el texto…");
    else progreso(desde, "Preparando el lector…");
  } });
  return r.data.text || "";
}
// Devuelve todo el texto de una imagen o PDF, un renglón por línea.
async function leerArchivo(file) {
  const esPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  if (!esPdf) return ocr(await achicarImagen(file, 2200), 0.1, 1);

  progreso(0.1, "Abriendo el PDF…");
  await cargarScript(CDN_PDF + "pdf.min.js");
  pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_PDF + "pdf.worker.min.js";
  const tarea = pdfjsLib.getDocument({ data: await file.arrayBuffer() });
  tarea.onPassword = (dar, motivo) => {
    const clave = prompt(motivo === 2 ? "Contraseña incorrecta. Probá de nuevo:" : "Este PDF tiene contraseña (muchos bancos usan tu DNI). Escribila:");
    if (clave) dar(clave); else tarea.destroy();
  };
  const pdf = await tarea.promise;
  const paginas = Math.min(pdf.numPages, 25);
  let lineas = [];
  for (let p = 1; p <= paginas; p++) {
    progreso(0.15 + 0.8 * p / paginas, `Leyendo página ${p} de ${paginas}…`);
    const tc = await (await pdf.getPage(p)).getTextContent();
    // Reconstruir los renglones: mismos "y" = mismo renglón, ordenados de izquierda a derecha.
    const its = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) || 8 }));
    its.sort((a, b) => b.y - a.y || a.x - b.x);
    let fila = [], yFila = null, cols = null;
    // Borde derecho (en puntos del PDF) de la última aparición de un texto en el renglón.
    const borde = (re) => {
      let r = null;
      fila.forEach(i => { const g = new RegExp(re.source, "gi"); let m; while ((m = g.exec(i.s))) { r = i.x + i.w * ((m.index + m[0].length) / i.s.length); if (!m[0]) break; } });
      return r;
    };
    const RE_NUM = /-?\d[\d.]*,\d{2}-?/;
    const cerrar = () => {
      if (!fila.length) return;
      fila.sort((a, b) => a.x - b.x);
      let txt = "", fin = null;
      fila.forEach(i => { txt += (fin != null && i.x - fin > i.h * 0.18 ? " " : "") + i.s; fin = i.x + i.w; });
      // Encabezado "PESOS   DOLAR": se recuerda dónde está cada columna y a cada renglón
      // siguiente se le anota en cuál cayó su último importe.
      const xP = borde(/PESOS/), xD = borde(/D[OÓ]LAR(ES)?/), xN = borde(RE_NUM);
      if (xP != null && xD != null && xD > xP && xN == null) cols = { xP, xD };
      else if (cols && xN != null) txt += Math.abs(xN - cols.xD) < Math.abs(xN - cols.xP) ? " «USD»" : " «ARS»";
      lineas.push(txt); fila = [];
    };
    its.forEach(i => { if (yFila == null || Math.abs(i.y - yFila) > Math.max(2.5, i.h * 0.45)) { cerrar(); yFila = i.y; } fila.push(i); });
    cerrar();
  }
  if (lineas.join("").replace(/\s/g, "").length > 60) return lineas.join("\n");

  // PDF escaneado (sin texto): se lee como imagen, hasta 6 páginas.
  let texto = "";
  const n = Math.min(pdf.numPages, 6);
  for (let p = 1; p <= n; p++) {
    const page = await pdf.getPage(p), vp = page.getViewport({ scale: 2 });
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    texto += await ocr(c, (p - 1) / n, p / n) + "\n";
  }
  return texto;
}

// ---- Comprobante: foto o PDF -> formulario ya completado
A.cargarComprobante = async () => {
  const file = await elegirArchivo("image/*,application/pdf");
  if (!file) return;
  hojaProgreso("Leyendo el comprobante");
  let datos = {}, aviso;
  try {
    const texto = await leerArchivo(file);
    datos = I.interpretarComprobante(texto, { categorias: categorias() });
    aviso = datos.monto ? "Leí el comprobante. <b>Revisá que el monto y la fecha estén bien</b> antes de guardar."
      : "No pude encontrar el total en el comprobante. Completalo a mano; el archivo queda adjunto.";
    if (!datos.monto) datos.monto = null;
  } catch (e) {
    aviso = "No pude leer el archivo (" + esc(e.message || "error") + "). Completá los datos a mano; el archivo queda adjunto.";
  }
  abrirMov({ ...datos, origen: "comprobante", archivo: file, aviso });
};

// ---- Resumen de tarjeta: PDF o captura -> lista de consumos para revisar
A.cargarResumen = async () => {
  const file = await elegirArchivo("application/pdf,image/*");
  if (!file) return;
  hojaProgreso("Leyendo el resumen");
  try {
    const texto = await leerArchivo(file);
    const descartadas = [], totales = [], banco = {};
    const items = I.interpretarResumen(texto.split(/\r?\n/), { categorias: categorias(), descartadas, totales, banco });
    if (!items.length) {
      abrirHoja("No encontré consumos", `<p class="muted">No pude reconocer renglones con fecha e importe en ese archivo. Funciona mejor con el <b>PDF original</b> que descargás del banco (no una foto).</p>
        <div class="acciones-fila col"><button class="btn" data-a="cargarResumen">Probar con otro archivo</button><button class="btn sec" data-a="nuevoMov">Cargar a mano</button></div>`);
      return;
    }
    // Marcar los que ya están cargados (misma fecha y mismo monto) para no duplicar.
    // Los consumos en dólares se guardan en dólares (si la base ya lo permite).
    if (!cap.usd) items.forEach(x => { if (x.moneda === "USD") x.incluir = false; });
    // Buscar los que ya están cargados para no duplicar: con la fecha de la compra o con
    // la del vencimiento. Cada movimiento guardado "tapa" un solo renglón del resumen.
    const clave = (fecha, m) => fecha + "|" + (m.tipo || "Egreso") + "|" + mon(m) + "|" + Number(m.monto).toFixed(2);
    const ya = {};
    movimientos.forEach(m => { (ya[clave(m.fecha, m)] = ya[clave(m.fecha, m)] || []).push(m.id); });
    const tomar = k => (ya[k] && ya[k].length) ? ya[k].shift() : null;
    items.forEach(x => {
      if (!x.incluir) return;
      const enVenc = banco.vencimiento ? tomar(clave(banco.vencimiento, x)) : null;
      const enCompra = enVenc ? null : tomar(clave(x.fecha, x));
      if (enVenc) { x.incluir = false; x.nota = "Ya estaba cargado"; x.existente = enVenc; x.yaEnFecha = true; }
      else if (enCompra) { x.incluir = false; x.nota = "Ya estaba cargado"; x.existente = enCompra; }
    });
    abrirRevision(items, { origen: "resumen", titulo: "Consumos del resumen", conFecha: true, descartadas, totales, banco });
  } catch (e) {
    abrirHoja("No pude leer el archivo", `<p class="muted">${esc(e.message || "Ocurrió un error al leer el archivo.")}</p>
      <div class="acciones-fila"><button class="btn" data-a="cargarResumen">Probar de nuevo</button></div>`);
  }
};

// ------------------------------------------- Revisar varios antes de guardar
let rv = null;
function abrirRevision(items, opc) {
  rv = Object.assign({ items, modoFecha: "compra", fechaFija: hoyISO() }, opc);
  // Un resumen de tarjeta se anota por defecto en la fecha en que se paga (vencimiento).
  if (rv.origen === "resumen" && !opc.modoFecha) {
    rv.modoFecha = "fija";
    if (rv.banco && rv.banco.vencimiento) rv.fechaFija = rv.banco.vencimiento;
  }
  const fijo = rv.modoFecha === "fija";
  const movidos = rv.items.filter(x => x.existente && !x.yaEnFecha).length;
  const yaCargados = rv.items.filter(x => x.existente).length;
  abrirHoja(rv.titulo, `
    ${rv.aviso ? `<div class="entendi">${rv.aviso}</div>` : ""}
    <p class="muted" style="margin-top:8px">Destildá lo que no quieras cargar y corregí lo que haga falta.</p>
    ${rv.conFecha ? `<label class="campo"><span>¿En qué fecha los anoto?</span>
      <div class="seg" id="rv-modo"><button class="${fijo ? "on" : ""}" data-a="rvModo" data-m="fija">Cuando se paga</button><button class="${fijo ? "" : "on"}" data-a="rvModo" data-m="compra">Fecha de cada compra</button></div></label>
      <div id="rv-fija" class="${fijo ? "" : "hidden"}"><input type="date" id="rv-fecha" style="margin-top:8px" value="${rv.fechaFija}">
        <p class="muted" style="margin-top:6px;font-size:13px">${rv.banco && rv.banco.vencimiento ? "Es el vencimiento de este resumen. " : "Poné la fecha de vencimiento del resumen. "}Todo queda en ese mes y la fecha de cada compra se anota en la descripción.</p>
        ${movidos ? `<label class="check"><input type="checkbox" id="rv-mover" checked>Pasar también a esa fecha los ${movidos} que ya tenías cargados con la fecha de compra</label>` : ""}</div>` : ""}
    ${!cap.usd && rv.items.some(x => x.moneda === "USD") ? `<div class="aviso-box" style="margin-top:12px">Hay consumos <b>en dólares</b>. Para guardarlos en dólares falta actualizar la base una vez: cerrá esto, andá a <b>Cuenta</b> y seguí los pasos. Por ahora quedan destildados.</div>` : ""}
    ${rv.origen === "resumen" ? `<div class="card" style="margin-top:12px;padding:14px">
      <b>Para comparar con tu resumen</b><div id="rv-sumas" class="num" style="margin-top:6px;font-size:14px"></div>
      ${rv.totales && rv.totales.length ? `<div class="muted" style="margin-top:8px;font-size:13px">Totales que figuran en el resumen:<br>${[...new Set(rv.totales)].slice(0, 8).map(esc).join("<br>")}</div>` : ""}
      <p class="muted" style="margin-top:8px;font-size:13px">Las devoluciones se cargan como ingreso y ya están restadas de los consumos. El saldo a pagar del banco además incluye saldo anterior, pagos e impuestos.</p></div>` : ""}
    <div class="acciones-fila" style="margin-top:12px;align-items:center">
      <button class="btn chico sec" data-a="rvTodos" data-v="1">Seleccionar todo</button>
      <button class="btn chico sec" data-a="rvTodos" data-v="0">Ninguno</button></div>
    ${yaCargados ? `<p class="muted" style="margin-top:8px;font-size:13px">${yaCargados} ya estaban cargados y vienen destildados. Si los tildás, <b>se actualizan</b> con lo que ves acá (fecha, monto, categoría): no se duplican.</p>` : ""}
    <div id="rv-lista">${rv.items.map((x, i) => `
      <div class="rev ${x.incluir ? "" : "off"}" data-n="${i}">
        <input type="checkbox" ${x.incluir ? "checked" : ""} data-c="rvCheck" aria-label="Incluir">
        <input data-k="descripcion" value="${esc(x.descripcion)}" aria-label="Descripción">
        <input data-k="monto" class="num" inputmode="decimal" value="${esc(numTxt(x.monto))}" data-i="rvTotal" aria-label="Monto">
        <div class="r2 ${cap.usd ? "r3" : ""}"><input type="date" data-k="fecha" value="${esc(x.fecha)}" aria-label="Fecha">
          <select data-k="categoria" aria-label="Categoría">${optsCat(categorias().includes(x.categoria) ? x.categoria : "Otros")}</select>
          ${cap.usd ? `<select data-k="moneda" data-c="rvTotal" aria-label="Moneda"><option value="ARS"${mon(x) === "ARS" ? " selected" : ""}>$</option><option value="USD"${mon(x) === "USD" ? " selected" : ""}>US$</option></select>` : ""}</div>
        ${x.nota || x.tipo === "Ingreso" ? `<div class="nota">${x.tipo === "Ingreso" ? `<span class="badge">Ingreso</span> ` : ""}${x.nota ? `<span class="badge aviso">${esc(x.nota)}</span>` : ""}</div>` : ""}
      </div>`).join("")}</div>
    ${rv.descartadas && rv.descartadas.length ? `<details style="margin-top:14px"${rv.verDescartadas ? " open" : ""}>
      <summary class="muted" style="cursor:pointer;padding:8px 0">¿Falta algún consumo? Hay ${rv.descartadas.length} renglones con importe que no reconocí</summary>
      <p class="muted">Tocá «Sumar» en los que sean consumos; después corregí la descripción y la fecha.</p>
      ${rv.descartadas.map((d, i) => `<div class="saldo-fila"><span style="font-size:13px;min-width:0;word-break:break-word">${esc(d.texto)}</span>
        <button class="btn chico sec" data-a="rvSumar" data-n="${i}">Sumar</button></div>`).join("")}</details>` : ""}
    <div class="rev-total"><div id="rv-error" class="error"></div><button class="btn" id="rv-guardar" data-a="guardarRevision"></button></div>`);
  A.rvTotal();
}
function leerRevision() {
  document.querySelectorAll("#rv-lista .rev").forEach(f => {
    const x = rv.items[Number(f.dataset.n)];
    x.incluir = f.querySelector("[data-c=rvCheck]").checked;
    f.querySelectorAll("[data-k]").forEach(c => { x[c.dataset.k] = c.dataset.k === "monto" ? I.parseMonto(c.value) : c.value; });
  });
}
// Explica el "saldo a pagar" del banco: saldo anterior - pagos + consumos + impuestos.
function saldoBanco(b, consumos, cargos) {
  if (b.saldoActual == null) return "";
  const ant = b.saldoAnterior || 0, pag = b.pagos || 0;
  const calculado = Math.round((ant - pag + consumos + cargos) * 100) / 100;
  const dif = Math.round((calculado - b.saldoActual) * 100) / 100;
  const arrastre = Math.round((ant - pag) * 100) / 100;
  const detalle = `consumos ${fmt(consumos)} ${cargos < 0 ? "−" : "+"} impuestos ${fmt(Math.abs(cargos))}`
    + (arrastre > 0 ? ` + ${fmt(arrastre)} que quedaba sin pagar del resumen anterior` : arrastre < 0 ? ` − ${fmt(-arrastre)} que pagaste de más el mes pasado` : "");
  return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line)">Saldo a pagar según el banco: <b>${fmt(b.saldoActual)}</b> `
    + (Math.abs(dif) < 0.01 ? `<span class="pos">✓ cierra</span>` : `<span class="neg">✗ con lo leído daría ${fmt(calculado)} (diferencia ${fmt(Math.abs(dif))})</span>`)
    + `<br><span class="muted" style="font-size:13px">= ${detalle}</span></div>`;
}

// Agrega a la lista un renglón del resumen que el lector había dejado afuera.
A.rvSumar = t => {
  leerRevision();
  const opc = rv, d = opc.descartadas.splice(Number(t.dataset.n), 1)[0], scroll = $("hoja").scrollTop;
  const valor = I.parseMonto(d.importe);
  const usd = /u\$s|us\$|dolar|\b(usd|brl|eur|clp|uyu|pyg|mxn|gbp|cop|pen|bob)\b/i.test(d.texto);
  const desc = d.texto.replace(/-?\s?\d{1,3}(?:\.\d{3})*,\d{2}-?/g, " ").replace(/[*_|]+/g, " ").replace(/\s{2,}/g, " ").trim();
  opc.items.push({ fecha: d.fecha || hoyISO(), descripcion: desc.charAt(0).toUpperCase() + desc.slice(1).toLowerCase(), monto: Math.abs(valor),
    categoria: I.adivinarCategoria(desc, categorias()), tipo: "Egreso", moneda: usd ? "USD" : "ARS", clase: "consumo", incluir: cap.usd || !usd, nota: usd ? "En dólares" : "Sumado a mano" });
  opc.verDescartadas = true;
  abrirRevision(opc.items, opc); $("hoja").scrollTop = scroll;
};
A.rvTodos = t => {
  const si = t.dataset.v === "1";
  document.querySelectorAll("#rv-lista .rev").forEach(f => { f.querySelector("[data-c=rvCheck]").checked = si; f.classList.toggle("off", !si); });
  A.rvTotal();
};
A.rvCheck = t => { t.closest(".rev").classList.toggle("off", !t.checked); A.rvTotal(); };
A.rvModo = t => { setTimeout(A.rvTotal, 0); rv.modoFecha = t.dataset.m; [...$("rv-modo").children].forEach(b => b.classList.toggle("on", b === t)); $("rv-fija").classList.toggle("hidden", rv.modoFecha !== "fija"); };
A.rvTotal = () => {
  leerRevision();
  const sel = rv.items.filter(x => x.incluir);
  const tot = { ARS: 0, USD: 0 };
  sel.forEach(x => { tot[mon(x)] += (x.tipo === "Ingreso" ? -1 : 1) * (x.monto || 0); });
  const act = sel.filter(x => x.existente).length;
  $("rv-guardar").textContent = sel.length ? `Guardar ${sel.length} movimiento${sel.length === 1 ? "" : "s"} (suman ${dosMonedas(tot)})` + (act ? ` · ${act === sel.length ? "se actualizan" : act + " se actualizan"}` : "") : "Nada seleccionado";
  const paraMover = rv.items.filter(x => x.existente && !x.yaEnFecha && !x.incluir).length;
  if (!sel.length && paraMover && rv.modoFecha === "fija") $("rv-guardar").textContent = `Pasar ${paraMover} movimientos a la fecha de pago`;
  $("rv-guardar").disabled = !sel.length && !(paraMover && rv.modoFecha === "fija");
  if ($("rv-sumas")) {
    // Consumos netos (compras menos devoluciones), sin impuestos: es lo que el banco llama "Total Consumos".
    const neto = moneda => rv.items.filter(x => mon(x) === moneda && x.clase !== "cargo")
      .reduce((a, x) => a + (x.tipo === "Ingreso" ? -1 : 1) * (x.monto || 0), 0);
    const cuantos = moneda => rv.items.filter(x => mon(x) === moneda && x.clase !== "cargo").length;
    const cargos = rv.items.filter(x => x.clase === "cargo");
    const sumaCargos = moneda => cargos.filter(x => mon(x) === moneda).reduce((a, x) => a + (x.tipo === "Ingreso" ? -1 : 1) * (x.monto || 0), 0);
    const b = rv.banco || {};
    const control = (leido, delBanco, moneda) => delBanco == null ? ""
      : Math.abs(leido - delBanco) < 0.01 ? ` <span class="pos">✓ coincide con el resumen</span>`
      : ` <span class="neg">✗ el resumen dice ${fmtM(delBanco, moneda)} (diferencia ${fmtM(Math.abs(leido - delBanco), moneda)})</span>`;
    $("rv-sumas").innerHTML = `Consumos en pesos: <b>${fmt(neto("ARS"))}</b> (${cuantos("ARS")})${control(neto("ARS"), b.pesos, "ARS")}`
      + (cuantos("USD") || b.usd ? `<br>Consumos en dólares: <b>${fmtM(neto("USD"), "USD")}</b> (${cuantos("USD")})${control(neto("USD"), b.usd, "USD")}` : "")
      + (cargos.length ? `<br>Impuestos y cargos: <b>${dosMonedas({ ARS: sumaCargos("ARS"), USD: sumaCargos("USD") })}</b> (${cargos.length})` : "")
      + `<br>Seleccionados para guardar: <b>${dosMonedas(tot)}</b> (${sel.length})`
      + saldoBanco(b, neto("ARS"), sumaCargos("ARS"));
  }
};
// Descripción con la fecha original de la compra cuando se anota en la fecha de pago.
function conCompra(x, fija) {
  const d = String(x.descripcion || "").trim();
  if (!fija || !x.fecha || x.fecha === fija || /\(compra \d/.test(d)) return d;
  const f = fechaDe(x.fecha);
  return `${d} (compra ${String(f.getDate()).padStart(2, "0")}/${String(f.getMonth() + 1).padStart(2, "0")})`.slice(0, 120);
}
A.guardarRevision = async () => {
  leerRevision();
  const sel = rv.items.filter(x => x.incluir);
  if (sel.some(x => isNaN(x.monto) || x.monto <= 0 || !x.fecha)) { $("rv-error").textContent = "Hay renglones seleccionados sin monto o sin fecha."; return; }
  if (rv.conFecha && rv.modoFecha === "fija" && !$("rv-fecha").value) { $("rv-error").textContent = "Elegí la fecha en la que se paga el resumen."; return; }
  if (!cap.usd && sel.some(x => mon(x) === "USD")) { $("rv-error").textContent = "Para guardar consumos en dólares falta actualizar la base (pestaña Cuenta). Destildalos o actualizá primero."; return; }
  const fija = rv.conFecha && rv.modoFecha === "fija" ? $("rv-fecha").value : null;
  const armar = x => {
    const f = { tipo: x.tipo || "Egreso", descripcion: conCompra(x, fija), monto: x.monto, categoria: x.categoria || "Otros", fecha: fija || x.fecha };
    if (cap.extras) f.origen = rv.origen;
    ponerMoneda(f, mon(x), rv.origen);
    return f;
  };
  // Nuevos: se agregan. Tildados que ya existían: se actualizan (no se duplican).
  const filas = sel.filter(x => !x.existente).map(armar);
  const actualizar = sel.filter(x => x.existente);
  // Los que ya estaban cargados con la fecha de compra se pasan a la fecha de pago.
  const mover = fija && $("rv-mover") && $("rv-mover").checked ? rv.items.filter(x => x.existente && !x.yaEnFecha && !x.incluir) : [];
  const btn = $("rv-guardar"); btn.disabled = true; btn.textContent = "Guardando…";
  for (const x of mover) {
    const { error } = await sb.from("movimientos").update({ fecha: fija, descripcion: conCompra(x, fija) }).eq("id", x.existente);
    if (error) { btn.disabled = false; A.rvTotal(); $("rv-error").textContent = "No se pudo mover un movimiento: " + traducirError(error.message); return; }
  }
  for (const x of actualizar) {
    const { error } = await sb.from("movimientos").update(armar(x)).eq("id", x.existente);
    if (error) { btn.disabled = false; A.rvTotal(); $("rv-error").textContent = "No se pudo actualizar un movimiento: " + traducirError(error.message); return; }
  }
  for (let i = 0; i < filas.length; i += 200) {
    const { error } = await sb.from("movimientos").insert(filas.slice(i, i + 200));
    if (error) { btn.disabled = false; A.rvTotal(); $("rv-error").textContent = "No se pudo guardar: " + traducirError(error.message); return; }
  }
  cerrarHoja();
  mesActual = fechaDe(fija || sel[0].fecha); mesActual.setDate(1); mesComp = null; vista = "movs";
  await cargarMovimientos();
  const hechos = [filas.length ? `${filas.length} nuevos` : "", actualizar.length ? `${actualizar.length} actualizados` : "", mover.length ? `${mover.length} pasados de fecha` : ""].filter(Boolean).join(", ");
  toast(`Listo: ${hechos} · ${nombreMes(mesActual, true)}`);
};

// ------------------------------------------------------- Exportar a Excel
function cargarSheetJS() { return cargarScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js").then(() => window.XLSX); }
function aoaMovimientos(lista) {
  const t = { ARS: { ing: 0, egr: 0 }, USD: { ing: 0, egr: 0 } };
  const filas = lista.map(m => {
    const v = parseFloat(m.monto) || 0;
    t[mon(m)][m.tipo === "Ingreso" ? "ing" : "egr"] += v;
    return [m.fecha, m.tipo, m.descripcion || "", m.categoria || "Otros", mon(m) === "USD" ? "Dólares" : "Pesos", v];
  });
  const pie = (nombre, x) => [["", "", "", "", "Ingresos " + nombre, x.ing], ["", "", "", "", "Egresos " + nombre, x.egr], ["", "", "", "", "Balance " + nombre, x.ing - x.egr]];
  return [["Fecha", "Tipo", "Descripción", "Categoría", "Moneda", "Monto"], ...filas, [], ...pie("en pesos", t.ARS),
    ...(t.USD.ing || t.USD.egr ? [[], ...pie("en dólares", t.USD)] : [])];
}
const COLS_MOV = [{ wch: 12 }, { wch: 10 }, { wch: 34 }, { wch: 16 }, { wch: 20 }, { wch: 12 }];
A.exportarMes = async t => {
  const lista = delMes().slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!lista.length) { toast("No hay movimientos este mes para exportar."); return; }
  t.disabled = true;
  try {
    const XLSX = await cargarSheetJS(), wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(aoaMovimientos(lista));
    ws["!cols"] = COLS_MOV;
    const nombre = nombreMes(mesActual, true);
    XLSX.utils.book_append_sheet(wb, ws, nombre.slice(0, 31));
    XLSX.writeFile(wb, `Billetera ${nombre}.xlsx`);
  } catch (e) { toast(e.message || "No se pudo exportar."); }
  t.disabled = false;
};
A.exportarAnio = async t => {
  const anio = mesActual.getFullYear();
  const lista = movimientos.filter(m => fechaDe(m.fecha).getFullYear() === anio).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (!lista.length) { toast("No hay movimientos en " + anio + " para exportar."); return; }
  t.disabled = true;
  try {
    const XLSX = await cargarSheetJS(), wb = XLSX.utils.book_new();
    const resumen = [["Mes (en pesos)", "Ingresos", "Egresos", "Balance"]];
    let tI = 0, tE = 0;
    for (let k = 0; k < 12; k++) {
      const dm = lista.filter(m => fechaDe(m.fecha).getMonth() === k && mon(m) === "ARS");
      if (!dm.length) continue;
      let ing = 0, egr = 0;
      dm.forEach(m => { const v = parseFloat(m.monto) || 0; if (m.tipo === "Ingreso") ing += v; else egr += v; });
      tI += ing; tE += egr;
      resumen.push([new Date(anio, k, 1).toLocaleDateString("es-AR", { month: "long" }), ing, egr, ing - egr]);
    }
    resumen.push([], ["TOTAL", tI, tE, tI - tE]);
    const wsR = XLSX.utils.aoa_to_sheet(resumen); wsR["!cols"] = [{ wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsR, "Resumen " + anio);
    const wsM = XLSX.utils.aoa_to_sheet(aoaMovimientos(lista)); wsM["!cols"] = COLS_MOV;
    XLSX.utils.book_append_sheet(wb, wsM, "Movimientos");
    XLSX.writeFile(wb, `Billetera año ${anio}.xlsx`);
  } catch (e) { toast(e.message || "No se pudo exportar."); }
  t.disabled = false;
};
