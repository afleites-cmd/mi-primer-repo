/* =========================================================================
   Billetera Pro — dividir gastos en grupo (un viaje, una cena…)
   Usa las variables y ayudas de app.js (sb, usuario, A, $, esc, fmt, abrirHoja…)
   ========================================================================= */
let grupos = [], accesosG = [], gastosG = [];
let grupoId = null;
const TIPOS_G = { viaje: ["✈️", "Viaje"], cena: ["🍽️", "Cena"], otro: ["👥", "Otro"] };
const idNuevo = () => "m" + Math.random().toString(36).slice(2, 10);
const codigoNuevo = () => Array.from({ length: 8 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const miNombre = () => { try { return localStorage.getItem("bp-nombre") || ""; } catch (e) { return ""; } };

async function cargarGrupos(sinRender) {
  const [g, a, x] = await Promise.all([
    sb.from("grupos").select("*").order("created_at", { ascending: false }),
    sb.from("grupo_accesos").select("*"),
    sb.from("grupo_gastos").select("*").order("fecha", { ascending: false }).order("created_at", { ascending: false })
  ]);
  if (g.error || a.error || x.error) { toast("No se pudieron cargar los grupos."); return; }
  grupos = g.data || []; accesosG = a.data || []; gastosG = x.data || [];
  if (!sinRender) render();
}
const grupoActual = () => grupos.find(g => g.id === grupoId);
const gastosDe = id => gastosG.filter(x => x.grupo_id === id);
const yoEn = g => (accesosG.find(a => a.grupo_id === g.id && a.user_id === usuario.id) || {}).miembro_id;
const conCuenta = (g, mid) => accesosG.some(a => a.grupo_id === g.id && a.miembro_id === mid);
const nombreDe = (g, mid) => (g.miembros.find(m => m.id === mid) || {}).nombre || "Alguien";
const saldosDe = g => I.calcularSaldos(g.miembros, gastosDe(g.id));
const inicial = n => esc((n || "?").trim().charAt(0).toUpperCase());
function textoSaldo(v) {
  if (Math.abs(v) < 0.005) return `<span class="muted">Al día</span>`;
  return v > 0 ? `<span class="pos num">${fmt(v)}<small>le deben</small></span>` : `<span class="neg num">${fmt(-v)}<small>debe</small></span>`;
}

// ------------------------------------------------------------ Lista de grupos
function vistaGrupos() {
  if (!cap.grupos) return `<header class="top"><h1>Dividir gastos</h1></header>` + tarjetaBase("los grupos");
  const tarjetas = grupos.map(g => {
    const yo = yoEn(g), s = saldosDe(g)[yo] || 0, [emo, tipo] = TIPOS_G[g.tipo] || TIPOS_G.otro;
    const estado = Math.abs(s) < 0.005 ? `<span class="muted">Estás al día</span>`
      : s > 0 ? `<span class="pos">Te deben <b class="num">${fmt(s)}</b></span>` : `<span class="neg">Debés <b class="num">${fmt(-s)}</b></span>`;
    return `<button class="card grupo-card" data-a="ir" data-v="grupo" data-g="${esc(g.id)}">
      <span class="emo">${emo}</span>
      <span class="txt" style="flex:1;min-width:0"><b style="display:block;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(g.nombre)}</b>
        <small class="muted">${tipo} · ${g.miembros.length} personas</small><br><small style="font-size:14px">${estado}</small></span>
      <span class="muted" style="font-size:22px">›</span></button>`;
  }).join("");
  return `<header class="top"><h1>Dividir gastos</h1></header>
    <div class="acciones-fila">
      <button class="btn" data-a="nuevoGrupo">Nuevo grupo</button>
      <button class="btn sec" data-a="abrirUnirme">Tengo un código</button>
    </div>
    ${tarjetas || `<section class="card"><div class="vacio" style="padding:14px 0">
      <div style="font-size:38px">✈️ 🍽️</div>
      <p style="margin-top:8px;color:var(--ink)"><b>Armá un grupo para un viaje o una cena</b></p>
      <p style="margin-top:6px">Cargá quién pagó cada cosa, repartí en partes iguales o ítem por ítem, y la app te dice quién le debe a quién. Podés invitar a los demás con un enlace.</p></div></section>`}`;
}

// --------------------------------------------------------------- Nuevo grupo
let ng = null;
A.nuevoGrupo = () => {
  ng = { tipo: "viaje", otros: [] };
  const sugerido = miNombre() || (usuario.email || "").split("@")[0].replace(/[._\d-]+/g, " ").trim().replace(/^./, c => c.toUpperCase());
  abrirHoja("Nuevo grupo", `
    <div class="seg" id="ng-tipo" style="margin-top:10px">${Object.keys(TIPOS_G).map(k =>
      `<button class="${k === ng.tipo ? "on" : ""}" data-a="ngTipo" data-t="${k}">${TIPOS_G[k][0]} ${TIPOS_G[k][1]}</button>`).join("")}</div>
    <label class="campo"><span>Nombre del grupo</span><input id="ng-nombre" placeholder="Ej.: Bariloche 2027" maxlength="50"></label>
    <label class="campo"><span>Tu nombre (como te ven los demás)</span><input id="ng-yo" value="${esc(sugerido)}" maxlength="40"></label>
    <label class="campo"><span>¿Quiénes más participan?</span>
      <div class="con-mic"><input id="ng-otro" placeholder="Nombre" maxlength="40" data-enter="ngAgregar">
      <button class="btn sec chico" data-a="ngAgregar">Agregar</button></div></label>
    <div class="chips" id="ng-chips" style="margin-top:10px"></div>
    <p class="muted" style="margin-top:8px">Después podés sumar más gente o invitarlos con un enlace.</p>
    <div id="ng-error" class="error"></div>
    <button class="btn" id="ng-crear" data-a="crearGrupo">Crear grupo</button>`);
};
A.ngTipo = t => { ng.tipo = t.dataset.t; [...$("ng-tipo").children].forEach(b => b.classList.toggle("on", b === t)); };
A.ngAgregar = () => {
  // Permite pegar varios nombres separados por coma.
  $("ng-otro").value.split(",").map(s => s.trim()).filter(Boolean).forEach(n => { if (!ng.otros.includes(n)) ng.otros.push(n); });
  $("ng-otro").value = ""; $("ng-otro").focus();
  $("ng-chips").innerHTML = ng.otros.map((n, i) => `<span class="chip quitar" data-a="ngQuitar" data-n="${i}">${esc(n)}</span>`).join("");
};
A.ngQuitar = t => { ng.otros.splice(Number(t.dataset.n), 1); $("ng-otro").value = ""; A.ngAgregar(); };
A.crearGrupo = async () => {
  if ($("ng-otro").value.trim()) A.ngAgregar();
  const nombre = $("ng-nombre").value.trim(), yo = $("ng-yo").value.trim();
  if (!nombre) { $("ng-error").textContent = "Ponele un nombre al grupo."; return; }
  if (!yo) { $("ng-error").textContent = "Escribí tu nombre."; return; }
  try { localStorage.setItem("bp-nombre", yo); } catch (e) {}
  const miembros = [{ id: idNuevo(), nombre: yo }, ...ng.otros.map(n => ({ id: idNuevo(), nombre: n }))];
  $("ng-crear").disabled = true;
  const { data, error } = await sb.from("grupos").insert({ nombre, tipo: ng.tipo, miembros, codigo: codigoNuevo() }).select().single();
  if (error) { $("ng-crear").disabled = false; $("ng-error").textContent = "No se pudo crear: " + traducirError(error.message); return; }
  cerrarHoja(); grupoId = data.id; vista = "grupo";
  await cargarGrupos();
  toast("Grupo creado");
};

// --------------------------------------------------------- Unirse con código
let un = null;
function abrirUnirme(codigo) {
  abrirHoja("Unirme a un grupo", `
    <p class="muted">Pedile a quien armó el grupo el código de 8 letras (o abrí el enlace que te mandó).</p>
    <label class="campo"><span>Código</span><input id="un-codigo" value="${esc(typeof codigo === "string" ? codigo : "")}" maxlength="8" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.14em;font-weight:700;text-align:center" data-enter="unBuscar"></label>
    <div id="un-error" class="error"></div>
    <div id="un-paso"><button class="btn" data-a="unBuscar">Buscar grupo</button></div>`);
  if (typeof codigo === "string" && codigo) A.unBuscar();
}
A.abrirUnirme = () => abrirUnirme("");
A.unBuscar = async () => {
  const codigo = $("un-codigo").value.trim().toUpperCase();
  $("un-error").textContent = "";
  if (codigo.length < 6) { $("un-error").textContent = "Escribí el código completo."; return; }
  const { data, error } = await sb.rpc("ver_grupo_por_codigo", { p_codigo: codigo });
  if (error) { $("un-error").textContent = traducirError(error.message); return; }
  if (!data) { $("un-error").textContent = "No existe un grupo con ese código."; return; }
  if (data.ya_soy) { cerrarHoja(); grupoId = data.id; vista = "grupo"; await cargarGrupos(); toast("Ya estabas en este grupo"); return; }
  un = { codigo, miembro: null };
  const libres = data.miembros.filter(m => !data.ocupados.includes(m.id));
  const [emo] = TIPOS_G[data.tipo] || TIPOS_G.otro;
  $("un-paso").innerHTML = `<div class="card" style="margin-top:0"><b style="font-size:18px">${emo} ${esc(data.nombre)}</b>
      <p class="muted">${data.miembros.map(m => esc(m.nombre)).join(", ")}</p></div>
    <label class="campo"><span>¿Quién sos en este grupo?</span>
      <div class="chips" id="un-chips">${libres.map(m => `<span class="chip" data-a="unElegir" data-m="${esc(m.id)}">${esc(m.nombre)}</span>`).join("")}
        <span class="chip on" data-a="unElegir" data-m="">No estoy en la lista</span></div></label>
    <input id="un-nombre" style="margin-top:10px" placeholder="Tu nombre" maxlength="40" value="${esc(miNombre())}">
    <div class="acciones-fila"><button class="btn" id="un-entrar" data-a="unEntrar">Unirme</button></div>`;
};
A.unElegir = t => {
  un.miembro = t.dataset.m || null;
  [...$("un-chips").children].forEach(c => c.classList.toggle("on", c === t));
  $("un-nombre").classList.toggle("hidden", !!un.miembro);
};
A.unEntrar = async () => {
  const nombre = $("un-nombre").value.trim();
  if (!un.miembro && !nombre) { $("un-error").textContent = "Escribí tu nombre o elegí quién sos."; return; }
  $("un-entrar").disabled = true;
  const { data, error } = await sb.rpc("unirse_a_grupo", { p_codigo: un.codigo, p_miembro: un.miembro, p_nombre: un.miembro ? null : nombre });
  if (error) { $("un-entrar").disabled = false; $("un-error").textContent = traducirError(error.message); return; }
  if (!un.miembro) { try { localStorage.setItem("bp-nombre", nombre); } catch (e) {} }
  cerrarHoja(); grupoId = data; vista = "grupo";
  await cargarGrupos();
  toast("¡Ya estás en el grupo!");
};

// ---------------------------------------------------------- Detalle del grupo
function vistaGrupo() {
  const g = grupoActual();
  if (!g) { vista = "grupos"; return vistaGrupos(); }
  const yo = yoEn(g), saldos = saldosDe(g), lista = gastosDe(g.id), pagos = I.simplificarDeudas(saldos);
  const total = lista.filter(x => x.tipo === "gasto").reduce((s, x) => s + (parseFloat(x.monto) || 0), 0);
  const mio = saldos[yo] || 0, [emo, tipo] = TIPOS_G[g.tipo] || TIPOS_G.otro;
  return `<header class="top"><button class="volver" data-a="ir" data-v="grupos" aria-label="Volver">‹</button>
      <h1 style="flex:1">${emo} ${esc(g.nombre)}</h1><button class="volver" data-a="actualizarGrupos" aria-label="Actualizar">↻</button></header>
    <section class="hero">
      <div class="lbl">${Math.abs(mio) < 0.005 ? "Tu saldo" : mio > 0 ? "Te deben" : "Debés"}</div>
      <div class="balance num">${fmt(Math.abs(mio))}</div>
      <div class="dos"><div><span class="lbl">Gastado entre todos</span><b class="num">${fmt(total)}</b></div>
        <div><span class="lbl">${tipo}</span><b>${g.miembros.length} personas</b></div></div>
    </section>
    <div class="rapidas" style="grid-template-columns:repeat(3,1fr)">
      <button class="rapida" data-a="nuevoGasto"><i style="font-size:20px;font-style:normal">＋</i>Agregar gasto</button>
      <button class="rapida" data-a="nuevoPago"><i style="font-size:18px;font-style:normal">⇄</i>Registrar pago</button>
      <button class="rapida" data-a="invitar"><i style="font-size:18px;font-style:normal">🔗</i>Invitar</button>
    </div>
    <section class="card"><div class="card-head"><h3>Saldos</h3><button class="btn chico sec" data-a="editarGrupo">Editar grupo</button></div>
      ${g.miembros.map(m => `<div class="saldo-fila"><span class="quien"><span class="avatar">${inicial(m.nombre)}</span>${esc(m.nombre)}${m.id === yo ? ` <span class="badge">vos</span>` : conCuenta(g, m.id) ? ` <span class="badge">con cuenta</span>` : ""}</span>
        <span class="cuanto">${textoSaldo(saldos[m.id] || 0)}</span></div>`).join("")}
    </section>
    ${pagos.length ? `<section class="card"><div class="card-head"><h3>Para quedar a mano</h3><button class="btn chico sec" data-a="compartirResumen">Compartir</button></div>
      ${pagos.map(p => `<div class="saldo-fila"><span class="quien"><b>${esc(nombreDe(g, p.de))}</b> le paga a <b>${esc(nombreDe(g, p.para))}</b></span>
        <span class="cuanto num">${fmt(p.monto)}<small><button class="btn chico fantasma" style="padding:2px 0" data-a="nuevoPago" data-de="${esc(p.de)}" data-para="${esc(p.para)}" data-monto="${p.monto}">Marcar pagado</button></small></span></div>`).join("")}
    </section>` : ""}
    <section class="card"><div class="card-head"><h3>Gastos y pagos</h3></div>
      <div class="lista">${lista.length ? lista.map(x => {
        const parte = (x.reparto || {})[yo] || 0, f = fechaDe(x.fecha).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
        return x.tipo === "pago"
          ? `<button class="item" data-a="editarPago" data-id="${esc(x.id)}"><span class="ico">⇄</span>
              <span class="txt"><b>${esc(nombreDe(g, x.pagado_por))} le pagó a ${esc(nombreDe(g, Object.keys(x.reparto || {})[0]))}</b><small>${f} · Pago</small></span>
              <span class="monto num">${fmt(x.monto)}</span></button>`
          : `<button class="item" data-a="editarGasto" data-id="${esc(x.id)}"><span class="ico">${x.modo === "items" ? "🧾" : "💸"}</span>
              <span class="txt"><b>${esc(x.descripcion || "Gasto")}</b><small>${f} · Pagó ${esc(x.pagado_por === yo ? "vos" : nombreDe(g, x.pagado_por))}</small></span>
              <span class="monto num">${fmt(x.monto)}<small>${parte ? "tu parte " + fmt(parte) : "no participás"}</small></span></button>`;
      }).join("") : `<div class="vacio">Todavía no hay gastos.<br>Tocá <b>Agregar gasto</b> para cargar el primero.</div>`}</div>
    </section>
    <div class="acciones-fila col" style="margin-top:18px">
      ${g.user_id === usuario.id ? `<button class="btn peligro" data-a="egEliminar">Eliminar ${g.tipo === "viaje" ? "este viaje" : g.tipo === "cena" ? "esta cena" : "este grupo"}</button>`
        : `<button class="btn peligro" data-a="egSalir">Salir del grupo</button>`}
    </div>`;
}
A.actualizarGrupos = async () => { await cargarGrupos(); toast("Actualizado"); };

// ------------------------------------------------------------ Gasto del grupo
let fg = null;
function abrirGasto(x) {
  const g = grupoActual(); if (!g) return;
  const todos = g.miembros.map(m => m.id);
  if (x) {
    const rep = x.reparto || {}, det = x.items || {};
    fg = { id: x.id, descripcion: x.descripcion || "", monto: parseFloat(x.monto), fecha: x.fecha, pagado_por: x.pagado_por,
      modo: x.modo || "igual", quienes: x.modo === "igual" ? Object.keys(rep) : todos.slice(),
      montos: Object.fromEntries(todos.map(id => [id, rep[id] || null])),
      items: (det.lista || []).map(i => ({ nombre: i.nombre, monto: i.monto, quienes: (i.quienes || []).slice() })), propina: det.propina || null, sumar: false };
  } else {
    fg = { id: null, descripcion: "", monto: null, fecha: hoyISO(), pagado_por: yoEn(g) || todos[0], modo: g.tipo === "cena" ? "items" : "igual",
      quienes: todos.slice(), montos: {}, items: [], propina: null, sumar: false };
  }
  if (!fg.items.length) fg.items.push({ nombre: "", monto: null, quienes: [] });
  abrirHoja(fg.id ? "Editar gasto" : "Nuevo gasto", `<div id="fg"></div>`);
  pintarGasto();
}
A.nuevoGasto = () => abrirGasto();
A.editarGasto = t => { const x = gastosG.find(y => y.id === t.dataset.id); if (x) abrirGasto(x); };

function pintarGasto() {
  const g = grupoActual(), M = g.miembros;
  let cuerpo;
  if (fg.modo === "igual") {
    cuerpo = `<label class="campo"><span>¿Entre quiénes se reparte?</span>
      <div class="chips">${M.map(m => `<span class="chip ${fg.quienes.includes(m.id) ? "on" : ""}" data-a="fgQuien" data-m="${esc(m.id)}">${esc(m.nombre)}</span>`).join("")}</div></label>`;
  } else if (fg.modo === "montos") {
    cuerpo = `<label class="campo"><span>¿Cuánto le toca a cada uno?</span></label>` + M.map(m =>
      `<div class="monto-fila"><span>${esc(m.nombre)}</span><input class="num" inputmode="decimal" placeholder="0" data-m="${esc(m.id)}" value="${esc(numTxt(fg.montos[m.id]))}" data-i="fgCambio"></div>`).join("");
  } else {
    cuerpo = `<label class="campo"><span>Ítems: tocá quién consumió cada uno</span></label>` + fg.items.map((it, n) => `
      <div class="item-caja"><div class="arriba">
          <input placeholder="Ítem (ej.: pizza)" value="${esc(it.nombre)}" data-in="${n}" maxlength="50">
          <input class="num" inputmode="decimal" placeholder="$" value="${esc(numTxt(it.monto))}" data-im="${n}" data-i="fgCambio">
          <button class="x" data-a="fgItemDel" data-n="${n}" aria-label="Quitar ítem">✕</button></div>
        <div class="chips">${M.map(m => `<span class="chip ${it.quienes.includes(m.id) ? "on" : ""}" data-a="fgItemQuien" data-n="${n}" data-m="${esc(m.id)}">${esc(m.nombre)}</span>`).join("")}
          <span class="chip ${it.quienes.length === M.length ? "on" : ""}" data-a="fgItemTodos" data-n="${n}">Todos</span></div></div>`).join("") + `
      <div class="acciones-fila" style="margin-top:8px">
        <button class="btn sec chico" data-a="fgItemAdd">+ Agregar ítem</button>
        <button class="btn sec chico" data-a="fgTicket">📷 Leer ticket</button></div>
      <div class="monto-fila"><span>Propina o servicio (se reparte en proporción)</span><input id="fg-propina" class="num" inputmode="decimal" placeholder="0" value="${esc(numTxt(fg.propina))}" data-i="fgCambio"></div>`;
  }
  $("fg").innerHTML = `
    <label class="campo"><span>Descripción</span><input id="fg-desc" value="${esc(fg.descripcion)}" placeholder="${g.tipo === "cena" ? "Ej.: Cena en la parrilla" : "Ej.: Nafta, supermercado…"}" maxlength="80"></label>
    <div class="fila2">
      <label class="campo"><span>Pagó</span><select id="fg-pagador">${M.map(m => `<option value="${esc(m.id)}"${m.id === fg.pagado_por ? " selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></label>
      <label class="campo"><span>Fecha</span><input type="date" id="fg-fecha" value="${esc(fg.fecha)}"></label>
    </div>
    <label class="campo"><span>¿Cómo se reparte?</span>
      <div class="seg">${[["igual", "Partes iguales"], ["items", "Por ítems"], ["montos", "Montos"]].map(([k, l]) =>
        `<button class="${fg.modo === k ? "on" : ""}" data-a="fgModo" data-m="${k}">${l}</button>`).join("")}</div></label>
    ${fg.modo === "items" ? "" : `<label class="campo"><span>Monto total</span><input class="monto-grande num" id="fg-monto" inputmode="decimal" placeholder="$ 0" value="${esc(numTxt(fg.monto))}" data-i="fgCambio"></label>`}
    ${cuerpo}
    <div class="resumen-rep" id="fg-resumen"></div>
    ${fg.id ? "" : `<label class="check"><input type="checkbox" id="fg-sumar" ${fg.sumar ? "checked" : ""}>Anotar mi parte también en mis gastos personales</label>`}
    <div id="fg-error" class="error"></div>
    <div class="acciones-fila col"><button class="btn" id="fg-guardar" data-a="guardarGasto">${fg.id ? "Guardar cambios" : "Guardar gasto"}</button>
      ${fg.id ? `<button class="btn peligro" data-a="eliminarGasto">Eliminar gasto</button>` : ""}</div>`;
  pintarResumenGasto();
}
// Pasa lo que está escrito en pantalla al objeto fg.
function leerGasto() {
  if (!$("fg-desc")) return;
  fg.descripcion = $("fg-desc").value.trim(); fg.pagado_por = $("fg-pagador").value; fg.fecha = $("fg-fecha").value;
  if ($("fg-monto")) fg.monto = I.parseMonto($("fg-monto").value);
  if ($("fg-sumar")) fg.sumar = $("fg-sumar").checked;
  if ($("fg-propina")) fg.propina = I.parseMonto($("fg-propina").value) || null;
  document.querySelectorAll("#fg [data-m][data-i]").forEach(c => { fg.montos[c.dataset.m] = I.parseMonto(c.value) || null; });
  document.querySelectorAll("#fg [data-in]").forEach(c => { fg.items[Number(c.dataset.in)].nombre = c.value.trim(); });
  document.querySelectorAll("#fg [data-im]").forEach(c => { fg.items[Number(c.dataset.im)].monto = I.parseMonto(c.value) || null; });
}
// Calcula cuánto le toca a cada uno con lo cargado hasta ahora.
function calcularGasto() {
  if (fg.modo === "items") {
    const validos = fg.items.filter(i => i.monto > 0);
    const r = I.repartirPorItems(validos, fg.propina);
    const error = !validos.length ? "Agregá al menos un ítem con su precio."
      : r.sinAsignar > 0 ? `Falta indicar quién consumió ${fmt(r.sinAsignar)} en ítems.` : "";
    return { reparto: r.reparto, total: r.total, error };
  }
  const total = fg.monto;
  if (isNaN(total) || !(total > 0)) return { reparto: {}, total: 0, error: "Ingresá el monto total." };
  if (fg.modo === "igual") {
    return { reparto: I.repartirIgual(total, fg.quienes), total, error: fg.quienes.length ? "" : "Elegí al menos una persona." };
  }
  const reparto = {}; let suma = 0;
  Object.keys(fg.montos).forEach(id => { if (fg.montos[id] > 0) { reparto[id] = fg.montos[id]; suma += fg.montos[id]; } });
  const dif = Math.round((total - suma) * 100) / 100;
  return { reparto, total, error: dif > 0 ? `Falta repartir ${fmt(dif)}.` : dif < 0 ? `Repartiste ${fmt(-dif)} de más.` : "" };
}
function pintarResumenGasto() {
  const g = grupoActual(), c = calcularGasto();
  const filas = g.miembros.filter(m => c.reparto[m.id] > 0).map(m =>
    `<div class="saldo-fila"><span class="quien">${esc(m.nombre)}</span><span class="cuanto num">${fmt(c.reparto[m.id])}</span></div>`).join("");
  $("fg-resumen").innerHTML = (fg.modo === "items" ? `<div class="saldo-fila"><span class="quien"><b>Total</b></span><span class="cuanto num">${fmt(c.total)}</span></div>` : "")
    + filas + (c.error ? `<div class="saldo-fila"><span class="muted">${esc(c.error)}</span></div>` : "");
}
A.fgCambio = () => { leerGasto(); pintarResumenGasto(); };
A.fgModo = t => { leerGasto(); fg.modo = t.dataset.m; pintarGasto(); };
A.fgQuien = t => { leerGasto(); const i = fg.quienes.indexOf(t.dataset.m); if (i >= 0) fg.quienes.splice(i, 1); else fg.quienes.push(t.dataset.m); pintarGasto(); };
A.fgItemAdd = () => { leerGasto(); fg.items.push({ nombre: "", monto: null, quienes: [] }); pintarGasto(); const c = document.querySelector(`#fg [data-in="${fg.items.length - 1}"]`); if (c) c.focus(); };
A.fgItemDel = t => { leerGasto(); fg.items.splice(Number(t.dataset.n), 1); if (!fg.items.length) fg.items.push({ nombre: "", monto: null, quienes: [] }); pintarGasto(); };
A.fgItemQuien = t => { leerGasto(); const q = fg.items[Number(t.dataset.n)].quienes, i = q.indexOf(t.dataset.m); if (i >= 0) q.splice(i, 1); else q.push(t.dataset.m); pintarGasto(); };
A.fgItemTodos = t => { leerGasto(); const it = fg.items[Number(t.dataset.n)], todos = grupoActual().miembros.map(m => m.id); it.quienes = it.quienes.length === todos.length ? [] : todos; pintarGasto(); };
// Saca los renglones de una foto del ticket y los agrega como ítems.
A.fgTicket = async () => {
  const file = await elegirArchivo("image/*,application/pdf");
  if (!file) return;
  leerGasto();
  const guardado = fg;
  hojaProgreso("Leyendo el ticket");
  let nuevos = [], fallo = "";
  try { nuevos = I.interpretarItems(await leerArchivo(file)); } catch (e) { fallo = e.message || "error"; }
  fg = guardado;
  if (nuevos.length) fg.items = fg.items.filter(i => i.nombre || i.monto).concat(nuevos.map(i => ({ ...i, quienes: [] })));
  abrirHoja(fg.id ? "Editar gasto" : "Nuevo gasto", `<div id="fg"></div>`);
  pintarGasto();
  toast(nuevos.length ? `Encontré ${nuevos.length} ítems. Revisalos y asignalos.` : fallo ? "No pude leer el ticket." : "No encontré ítems con precio en el ticket.");
};
A.guardarGasto = async () => {
  leerGasto();
  const g = grupoActual(), c = calcularGasto(), err = $("fg-error");
  err.textContent = "";
  if (c.error) { err.textContent = c.error; return; }
  if (!fg.fecha) { err.textContent = "Elegí una fecha."; return; }
  const desc = fg.descripcion || (g.tipo === "cena" ? "Cena" : "Gasto");
  const fila = { grupo_id: g.id, tipo: "gasto", descripcion: desc, monto: c.total, pagado_por: fg.pagado_por, reparto: c.reparto, modo: fg.modo, fecha: fg.fecha,
    items: fg.modo === "items" ? { lista: fg.items.filter(i => i.monto > 0), propina: fg.propina || 0 } : null };
  $("fg-guardar").disabled = true;
  const { error } = fg.id ? await sb.from("grupo_gastos").update(fila).eq("id", fg.id) : await sb.from("grupo_gastos").insert(fila);
  if (error) { $("fg-guardar").disabled = false; err.textContent = "No se pudo guardar: " + traducirError(error.message); return; }
  const miParte = c.reparto[yoEn(g)] || 0;
  let extra = "";
  if (!fg.id && fg.sumar && miParte > 0) {
    const mov = { tipo: "Egreso", descripcion: `${desc} (${g.nombre})`, monto: miParte, fecha: fg.fecha,
      categoria: g.tipo === "cena" ? "Comida" : I.adivinarCategoria(desc, categorias()) };
    if (cap.extras) mov.origen = "grupo";
    const r = await sb.from("movimientos").insert(mov);
    extra = r.error ? "" : ` y tu parte (${fmt(miParte)}) en tus gastos`;
    if (!r.error) cargarMovimientos(true);
  }
  cerrarHoja(); await cargarGrupos(); toast("Gasto guardado" + extra);
};
A.eliminarGasto = async () => {
  if (!confirm("¿Eliminar este gasto del grupo?")) return;
  const { error } = await sb.from("grupo_gastos").delete().eq("id", fg.id);
  if (error) { toast("No se pudo eliminar: " + traducirError(error.message)); return; }
  cerrarHoja(); await cargarGrupos(); toast("Gasto eliminado");
};

// ------------------------------------------------------ Pago entre integrantes
let fp = null;
function abrirPago(d) {
  const g = grupoActual(), M = g.miembros;
  if (M.length < 2) { toast("Sumá a alguien más al grupo primero."); return; }
  fp = Object.assign({ id: null, de: yoEn(g) || M[0].id, para: null, monto: null, fecha: hoyISO() }, d);
  if (!fp.para || fp.para === fp.de) fp.para = (M.find(m => m.id !== fp.de) || M[0]).id;
  const opts = sel => M.map(m => `<option value="${esc(m.id)}"${m.id === sel ? " selected" : ""}>${esc(m.nombre)}</option>`).join("");
  abrirHoja(fp.id ? "Editar pago" : "Registrar un pago", `
    <p class="muted">Anotá cuando alguien le devuelve plata a otro, así los saldos se actualizan.</p>
    <div class="fila2"><label class="campo"><span>Pagó</span><select id="fp-de">${opts(fp.de)}</select></label>
      <label class="campo"><span>Recibió</span><select id="fp-para">${opts(fp.para)}</select></label></div>
    <label class="campo"><span>Monto</span><input class="monto-grande num" id="fp-monto" inputmode="decimal" placeholder="$ 0" value="${esc(numTxt(fp.monto))}"></label>
    <label class="campo"><span>Fecha</span><input type="date" id="fp-fecha" value="${esc(fp.fecha)}"></label>
    <div id="fp-error" class="error"></div>
    <div class="acciones-fila col"><button class="btn" id="fp-guardar" data-a="guardarPago">Guardar pago</button>
      ${fp.id ? `<button class="btn peligro" data-a="eliminarPago">Eliminar pago</button>` : ""}</div>`);
}
A.nuevoPago = t => abrirPago(t.dataset.de ? { de: t.dataset.de, para: t.dataset.para, monto: Number(t.dataset.monto) } : {});
A.editarPago = t => { const x = gastosG.find(y => y.id === t.dataset.id); if (x) abrirPago({ id: x.id, de: x.pagado_por, para: Object.keys(x.reparto || {})[0], monto: parseFloat(x.monto), fecha: x.fecha }); };
A.guardarPago = async () => {
  const de = $("fp-de").value, para = $("fp-para").value, monto = I.parseMonto($("fp-monto").value), fecha = $("fp-fecha").value, err = $("fp-error");
  if (de === para) { err.textContent = "Elegí dos personas distintas."; return; }
  if (isNaN(monto) || monto <= 0) { err.textContent = "Ingresá un monto válido."; return; }
  const fila = { grupo_id: grupoId, tipo: "pago", descripcion: "Pago", monto, pagado_por: de, reparto: { [para]: monto }, modo: null, items: null, fecha: fecha || hoyISO() };
  $("fp-guardar").disabled = true;
  const { error } = fp.id ? await sb.from("grupo_gastos").update(fila).eq("id", fp.id) : await sb.from("grupo_gastos").insert(fila);
  if (error) { $("fp-guardar").disabled = false; err.textContent = "No se pudo guardar: " + traducirError(error.message); return; }
  cerrarHoja(); await cargarGrupos(); toast("Pago registrado");
};
A.eliminarPago = async () => {
  if (!confirm("¿Eliminar este pago?")) return;
  const { error } = await sb.from("grupo_gastos").delete().eq("id", fp.id);
  if (error) { toast("No se pudo eliminar."); return; }
  cerrarHoja(); await cargarGrupos(); toast("Pago eliminado");
};

// ------------------------------------------------------- Invitar y compartir
const enlaceGrupo = g => location.origin + location.pathname + "?unirme=" + g.codigo;
async function compartir(texto, titulo) {
  if (navigator.share) { try { await navigator.share({ title: titulo, text: texto }); return; } catch (e) { if (e.name === "AbortError") return; } }
  window.open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank", "noopener");
}
A.invitar = () => {
  const g = grupoActual();
  abrirHoja("Invitar al grupo", `
    <p class="muted">Mandales el enlace. Cada uno entra con su propia cuenta (o se crea una), elige quién es en el grupo y ya puede ver y cargar gastos.</p>
    <div class="codigo">${esc(g.codigo)}</div>
    <div class="acciones-fila col">
      <button class="btn" data-a="compartirInvitacion">Compartir enlace</button>
      <button class="btn sec" data-a="copiarEnlace">Copiar enlace</button></div>`);
};
A.compartirInvitacion = () => { const g = grupoActual(); compartir(`Sumate a "${g.nombre}" para dividir los gastos: ${enlaceGrupo(g)}\nCódigo: ${g.codigo}`, g.nombre); };
A.copiarEnlace = async () => { try { await navigator.clipboard.writeText(enlaceGrupo(grupoActual())); toast("Enlace copiado"); } catch (e) { toast("No se pudo copiar. Usá el código."); } };
A.compartirResumen = () => {
  const g = grupoActual(), saldos = saldosDe(g), pagos = I.simplificarDeudas(saldos);
  const total = gastosDe(g.id).filter(x => x.tipo === "gasto").reduce((s, x) => s + (parseFloat(x.monto) || 0), 0);
  const lineas = [`*${g.nombre}* — gastado entre todos: ${fmt(total)}`, "", "Para quedar a mano:",
    ...pagos.map(p => `• ${nombreDe(g, p.de)} le paga ${fmt(p.monto)} a ${nombreDe(g, p.para)}`), "", "Detalle: " + enlaceGrupo(g)];
  compartir(lineas.join("\n"), g.nombre);
};

// ------------------------------------------------- Integrantes / editar grupo
A.editarGrupo = () => {
  const g = grupoActual(), yo = yoEn(g), duenio = g.user_id === usuario.id;
  const usados = new Set(gastosDe(g.id).flatMap(x => [x.pagado_por, ...Object.keys(x.reparto || {})]));
  abrirHoja("Grupo e integrantes", `
    <label class="campo"><span>Nombre del grupo</span><input id="eg-nombre" value="${esc(g.nombre)}" maxlength="50"></label>
    <label class="campo"><span>Integrantes</span></label>
    ${g.miembros.map(m => `<div class="saldo-fila"><span class="quien"><span class="avatar">${inicial(m.nombre)}</span>${esc(m.nombre)}
        ${m.id === yo ? `<span class="badge">vos</span>` : conCuenta(g, m.id) ? `<span class="badge">con cuenta</span>` : ""}</span>
      ${m.id !== yo && !usados.has(m.id) && !conCuenta(g, m.id) ? `<button class="btn chico peligro" data-a="egQuitar" data-m="${esc(m.id)}">Quitar</button>` : ""}</div>`).join("")}
    <label class="campo"><span>Sumar a alguien</span>
      <div class="con-mic"><input id="eg-nuevo" placeholder="Nombre" maxlength="40" data-enter="egAgregar"><button class="btn sec chico" data-a="egAgregar">Agregar</button></div></label>
    <div id="eg-error" class="error"></div>
    <div class="acciones-fila col"><button class="btn" data-a="egGuardar">Guardar</button>
      ${duenio ? `<button class="btn peligro" data-a="egEliminar">Eliminar el grupo</button>` : `<button class="btn peligro" data-a="egSalir">Salir del grupo</button>`}</div>`);
};
async function guardarMiembros(miembros, nombre) {
  const g = grupoActual();
  const { error } = await sb.from("grupos").update({ miembros, nombre: nombre || g.nombre }).eq("id", g.id);
  if (error) { $("eg-error").textContent = "No se pudo guardar: " + traducirError(error.message); return false; }
  await cargarGrupos(); return true;
}
A.egAgregar = async () => {
  const n = $("eg-nuevo").value.trim(); if (!n) return;
  if (await guardarMiembros([...grupoActual().miembros, { id: idNuevo(), nombre: n }], $("eg-nombre").value.trim())) A.editarGrupo();
};
A.egQuitar = async t => { if (await guardarMiembros(grupoActual().miembros.filter(m => m.id !== t.dataset.m), $("eg-nombre").value.trim())) A.editarGrupo(); };
A.egGuardar = async () => {
  const n = $("eg-nombre").value.trim(); if (!n) { $("eg-error").textContent = "El grupo necesita un nombre."; return; }
  if ($("eg-nuevo").value.trim()) { await A.egAgregar(); }
  if (await guardarMiembros(grupoActual().miembros, n)) { cerrarHoja(); toast("Guardado"); }
};
A.egEliminar = async () => {
  if (!confirm("¿Eliminar el grupo con todos sus gastos? No se puede deshacer.")) return;
  const { data, error } = await sb.from("grupos").delete().eq("id", grupoId).select();
  if (error) { toast("No se pudo eliminar: " + traducirError(error.message)); return; }
  if (!data || !data.length) { toast("No se pudo eliminar: solo puede hacerlo quien creó el grupo."); return; }
  cerrarHoja(); vista = "grupos"; await cargarGrupos(); toast("Grupo eliminado");
};
A.egSalir = async () => {
  if (!confirm("¿Salir de este grupo? Vas a dejar de verlo.")) return;
  const { error } = await sb.from("grupo_accesos").delete().eq("grupo_id", grupoId).eq("user_id", usuario.id);
  if (error) { toast("No se pudo salir."); return; }
  cerrarHoja(); vista = "grupos"; await cargarGrupos(); toast("Saliste del grupo");
};
