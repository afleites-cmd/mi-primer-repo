/* ==========================================================================
   Billetera Pro — funciones "puras" para interpretar texto.
   No tocan la pantalla ni la base de datos: reciben texto y devuelven datos.
   - interpretarFrase():      lo que dictás por voz  -> movimientos
   - interpretarComprobante(): texto de un ticket/transferencia -> movimiento
   - interpretarResumen():     texto de un resumen de tarjeta -> lista de consumos
   - calcularSaldos() / simplificarDeudas(): cuentas de los grupos
   ========================================================================== */
(function (root) {
  "use strict";

  const sinAcentos = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const norm = s => sinAcentos(s).toLowerCase();
  const redondear = n => Math.round((Number(n) || 0) * 100) / 100;
  const capitalizar = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

  function isoDe(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------- Montos
  // Convierte "1.234,56", "15.000", "1500,5", "1,234.56" a número.
  function parseMonto(txt) {
    let s = String(txt == null ? "" : txt).replace(/[^\d.,-]/g, "");
    if (!s) return NaN;
    const neg = /^-|-$/.test(s);
    s = s.replace(/-/g, "");
    const tienePunto = s.includes("."), tieneComa = s.includes(",");
    if (tienePunto && tieneComa) {
      const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
      const mil = dec === "," ? "." : ",";
      s = s.split(mil).join("").replace(dec, ".");
    } else if (tieneComa) {
      const p = s.split(",");
      s = (p.length === 2 && p[1].length !== 3) ? p[0] + "." + p[1] : p.join("");
    } else if (tienePunto) {
      const p = s.split(".");
      const miles = p.slice(1).every(x => x.length === 3);
      s = miles ? p.join("") : p[0] + "." + p.slice(1).join("");
    }
    const n = parseFloat(s);
    return isNaN(n) ? NaN : (neg ? -n : n);
  }

  // ------------------------------------------------------------ Categorías
  const CATEGORIAS_BASE = ["Comida", "Combustible", "Vivienda", "Transporte", "Salud",
    "Servicios", "Compras", "Ocio", "Educación", "Impuestos", "Sueldos", "Otros"];

  const PALABRAS_CAT = {
    "Combustible": ["nafta", "combustible", "ypf", "shell", "shellbox", "axion", "gnc", "gasoil", "estacion de servicio", "puma energy"],
    "Comida": ["super", "supermercado", "almuerzo", "cena", "desayuno", "merienda", "comida", "restaurante", "restaurant",
      "resto", "delivery", "pedidosya", "pedidos ya", "rappi", "cafe", "cafeteria", "panaderia", "verduleria",
      "carniceria", "coto", "carrefour", "jumbo", "disco", "changomas", "mcdonald", "burger", "helado", "heladeria",
      "kiosco", "pizza", "pedidosya", "starbucks", "churros", "bkf", "empanadas", "asado", "parrilla", "sushi", "almacen", "fiambreria", "dietetica", "mostaza", "bebidas"],
    "Vivienda": ["alquiler", "expensas", "luz", "gas", "agua", "edenor", "edesur", "metrogas", "aysa", "abl",
      "ferreteria", "plomero", "electricista", "muebles", "easy", "sodimac"],
    "Transporte": ["uber", "cabify", "taxi", "sube", "peaje", "colectivo", "tren", "subte", "estacionamiento", "didi",
      "uberrides", "ubertrip", "ubr", "ausol", "auoeste", "ceamse", "autopistas", "pasaje", "vuelo", "aerolineas", "mecanico", "taller", "lavadero", "autopista", "ausa"],
    "Salud": ["farmacia", "farmacity", "medico", "obra social", "prepaga", "osde", "swiss medical", "dentista",
      "odontologo", "psicologo", "terapia", "remedios", "medicamentos", "optica", "analisis", "galeno", "medife"],
    "Servicios": ["netflix", "spotify", "disney", "youtube", "hbo", "max", "personal", "claro", "movistar", "telecentro",
      "fibertel", "flow", "google", "apple", "icloud", "internet", "celular", "telefono", "suscripcion", "prime video",
      "chatgpt", "openai", "microsoft", "directv", "cablevision"],
    "Compras": ["mercadolibre", "mercado libre", "merpago", "ropa", "zapatillas", "amazon", "shopping", "regalo",
      "fravega", "duty free", "lojas", "acessorios", "garbarino", "musimundo", "zara", "nike", "adidas", "tienda", "libreria", "perfumeria"],
    "Ocio": ["cine", "teatro", "passline", "bar", "salida", "entradas", "recital", "boliche", "cerveza", "birra", "juego",
      "steam", "playstation", "gimnasio", "gym", "cancha", "futbol", "hotel", "airbnb", "viaje", "vacaciones"],
    "Educación": ["colegio", "universidad", "facultad", "curso", "libro", "libros", "capacitacion", "matricula", "udemy"],
    "Impuestos": ["afip", "arca", "monotributo", "impuesto", "impuestos", "arba", "patente", "ganancias", "iva",
      "percepcion", "sellos", "comision", "intereses", "seguro"],
    "Sueldos": ["sueldo", "salario", "honorarios", "aguinaldo", "quincena"]
  };

  // Devuelve la categoría más probable para una descripción.
  function adivinarCategoria(texto, categoriasUsuario) {
    const t = " " + norm(texto).replace(/[^a-z0-9]+/g, " ") + " ";
    for (const c of (categoriasUsuario || [])) {
      const n = norm(c).trim();
      if (n.length > 2 && n !== "otros" && t.includes(" " + n + " ")) return c;
    }
    for (const cat of Object.keys(PALABRAS_CAT)) {
      for (const p of PALABRAS_CAT[cat]) if (t.includes(" " + p + " ") || (p.length > 5 && t.includes(p))) return cat;
    }
    return "Otros";
  }

  // --------------------------------------------------- Números en palabras
  const NUM_PAL = {
    cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
    diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
    diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23,
    veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
    treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
    cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
    cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
    setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900
  };
  const MULT = { mil: 1e3, lucas: 1e3, luca: 1e3, k: 1e3, millon: 1e6, millones: 1e6, palo: 1e6, palos: 1e6 };
  const esDigitos = t => /^\$?\d[\d.,]*$/.test(t);

  // Busca todas las cantidades en una lista de palabras. Devuelve [{valor, desde, hasta, fuerte}]
  function buscarCantidades(tokens) {
    const res = [];
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      const arranca = esDigitos(t) || (t in NUM_PAL) || (t in MULT && t !== "k" && t !== "palo" && t !== "palos") || t === "medio" || t === "media";
      if (!arranca) { i++; continue; }
      let total = 0, actual = 0, j = i, fuerte = t.startsWith("$"), huboAlgo = false;
      while (j < tokens.length) {
        const w = tokens[j];
        if (esDigitos(w)) {
          const v = parseMonto(w);
          if (isNaN(v)) break;
          if (w.startsWith("$")) fuerte = true;
          actual += v; huboAlgo = true;
        } else if (w in NUM_PAL) {
          actual += NUM_PAL[w]; huboAlgo = true;
        } else if (w in MULT) {
          total += (actual || 1) * MULT[w]; actual = 0; fuerte = true; huboAlgo = true;
        } else if ((w === "medio" || w === "media") && j === i) {
          // "medio palo" / "media luca"
          if (tokens[j + 1] in MULT) { total += 0.5 * MULT[tokens[j + 1]]; j++; fuerte = true; huboAlgo = true; }
          else break;
        } else if (w === "y" && huboAlgo && (tokens[j + 1] === "medio" || tokens[j + 1] === "media")) {
          // "dos mil y medio", "un palo y medio": medio de la última unidad nombrada
          const ult = tokens[j - 1];
          total += 0.5 * (MULT[ult] || 1); j++;
        } else if (w === "y" && huboAlgo && (tokens[j + 1] in NUM_PAL) && NUM_PAL[tokens[j + 1]] < 10 && actual % 100 >= 20 && actual % 10 === 0) {
          // "treinta y cinco"
        } else break;
        j++;
      }
      if (!huboAlgo) { i++; continue; }
      if (tokens[j] === "pesos" || tokens[j] === "mangos") fuerte = true;
      res.push({ valor: redondear(total + actual), desde: i, hasta: j, fuerte });
      i = Math.max(j, i + 1);
    }
    return res;
  }

  // ----------------------------------------------------------------- Fechas
  const MESES = { ene: 0, enero: 0, feb: 1, febrero: 1, mar: 2, marzo: 2, abr: 3, abril: 3, may: 4, mayo: 4,
    jun: 5, junio: 5, jul: 6, julio: 6, ago: 7, agosto: 7, sep: 8, set: 8, sept: 8, septiembre: 8, setiembre: 8,
    oct: 9, octubre: 9, nov: 10, noviembre: 10, dic: 11, diciembre: 11 };
  const DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };

  // Si falta el año: usa el actual, y si queda en el futuro, el anterior.
  function armarFecha(dia, mes, anio, hoy) {
    hoy = hoy || new Date();
    let a = anio;
    if (a == null || isNaN(a)) {
      a = hoy.getFullYear();
      const tent = new Date(a, mes, dia);
      if (tent.getTime() - hoy.getTime() > 7 * 864e5) a--;
    } else if (a < 100) a += 2000;
    const d = new Date(a, mes, dia);
    if (d.getMonth() !== mes || d.getDate() !== dia || a < 2000 || a > 2100) return null;
    return isoDe(d);
  }

  // Saca la fecha de una frase hablada. Devuelve {fecha, resto}
  function extraerFechaHablada(textoNorm, hoy) {
    let t = " " + textoNorm + " ", fecha = null;
    const quitar = re => { t = t.replace(re, " "); };
    const dias = n => { const d = new Date(hoy); d.setDate(d.getDate() - n); return isoDe(d); };
    let m;
    if (/\b(anteayer|antes de ayer|antier)\b/.test(t)) { fecha = dias(2); quitar(/\b(anteayer|antes de ayer|antier)\b/); }
    else if (/\bayer\b/.test(t)) { fecha = dias(1); quitar(/\bayer\b/); }
    else if (/\b(hoy|recien)\b/.test(t)) { fecha = dias(0); quitar(/\b(hoy|recien)\b/); }
    else if ((m = t.match(/\b(?:el |del )?(?:dia )?(\d{1,2}) de (ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)(?: (?:de |del )?(\d{4}))?\b/))) {
      fecha = armarFecha(+m[1], MESES[m[2]], m[3] ? +m[3] : null, hoy); quitar(m[0]);
    } else if ((m = t.match(/\b(?:el |del )?(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
      fecha = armarFecha(+m[1], +m[2] - 1, m[3] ? +m[3] : null, hoy); quitar(m[0]);
    } else if ((m = t.match(/\b(?:el |del )(?:dia )?(domingo|lunes|martes|miercoles|jueves|viernes|sabado)(?: pasado)?\b/))) {
      let atras = (hoy.getDay() - DIAS[m[1]] + 7) % 7; if (atras === 0) atras = 7;
      fecha = dias(atras); quitar(m[0]);
    } else if ((m = t.match(/\b(?:el |del )dia (\d{1,2})\b/))) {
      let d = new Date(hoy.getFullYear(), hoy.getMonth(), +m[1]);
      if (d > hoy) d = new Date(hoy.getFullYear(), hoy.getMonth() - 1, +m[1]);
      fecha = isoDe(d); quitar(m[0]);
    }
    return { fecha, resto: t.replace(/\s+/g, " ").trim() };
  }

  // ---------------------------------------------------------------- Dictado
  const RE_INGRESO = /\b(cobre|cobro|me pagaron|me pago|me depositaron|me transfirieron|me transfirio|ingreso|ingresos|ingresaron|entraron|entro|recibi|gane|vendi|sueldo|aguinaldo|me devolvieron|reintegro)\b/;
  const RELLENO = new Set(["gaste", "gasto", "gastos", "gastamos", "pague", "pago", "pagamos", "compre", "compramos", "cargue",
    "carga", "cargar", "cargame", "anota", "anotame", "anotar", "agrega", "agregar", "agregame", "registra", "registrar",
    "puse", "fueron", "fue", "salio", "costo", "me", "un", "una", "unos", "unas", "el", "la", "los", "las", "de", "del",
    "en", "por", "para", "con", "al", "a", "pesos", "peso", "mangos", "egreso", "ingreso", "que", "y", "son", "eran",
    "cobre", "cobro", "recibi", "pagaron", "depositaron", "entraron", "entro", "gane", "tipo", "como", "mas", "o", "menos",
    "aproximadamente", "total", "monto", "importe", "le", "lo", "se", "es", "hice", "hizo", "transferi", "transferencia de"]);

  // Interpreta UNA frase ("gasté 15 mil en nafta ayer") -> movimiento o null si no hay monto.
  function interpretarUna(frase, opciones) {
    const o = opciones || {}, hoy = o.hoy || new Date();
    let t = norm(frase).replace(/\$\s+/g, "$").replace(/[¿?¡!"]/g, " ").replace(/(\d)\s*k\b/g, "$1 k")
      .replace(/([a-z]),/g, "$1 ").replace(/\.(\s|$)/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return null;
    const esIngreso = RE_INGRESO.test(t);
    // "20 dólares", "USD 20", "u$s 20": el movimiento queda en dólares.
    let moneda = "ARS";
    t = t.replace(/u\$s|us\$/g, " dolares ");
    if (/\b(dolares|dolar|usd)\b/.test(t)) { moneda = "USD"; t = t.replace(/\b(dolares|dolar|usd)\b/g, " pesos "); }
    t = t.replace(/\ben \d{1,2} cuotas?\b/g, " ");
    const f = extraerFechaHablada(t, hoy);
    const tokens = f.resto.split(" ").filter(Boolean);
    const cants = buscarCantidades(tokens).filter(c => c.valor > 0);
    if (!cants.length) return null;
    const elegida = cants.find(c => c.fuerte) || cants.slice().sort((a, b) => b.valor - a.valor)[0];
    const resto = tokens.filter((_, i) => i < elegida.desde || i >= elegida.hasta);
    // Quitar palabras de relleno al principio y al final; en el medio se respetan.
    let ini = 0, fin = resto.length;
    while (ini < fin && RELLENO.has(resto[ini])) ini++;
    while (fin > ini && RELLENO.has(resto[fin - 1])) fin--;
    // Recuperar el texto original (con acentos) de esas palabras cuando se pueda.
    const originales = String(frase).replace(/[¿?¡!",.;]/g, " ").split(/\s+/).filter(Boolean);
    const mapa = {}; originales.forEach(w => { const k = norm(w); if (!(k in mapa)) mapa[k] = w.toLowerCase(); });
    const desc = resto.slice(ini, fin).map(w => mapa[w] || w).join(" ");
    const descripcion = capitalizar(desc);
    let categoria = adivinarCategoria(descripcion, o.categorias);
    if (esIngreso && categoria === "Otros" && /sueldo|salario|aguinaldo|honorarios/.test(t)) categoria = "Sueldos";
    return {
      tipo: esIngreso ? "Ingreso" : "Egreso",
      descripcion: descripcion || (esIngreso ? "Ingreso" : "Gasto"),
      monto: elegida.valor,
      categoria,
      fecha: f.fecha || isoDe(hoy),
      moneda
    };
  }

  // Interpreta un dictado que puede traer varios movimientos:
  // "gasté 5 mil en nafta y 3 mil en el almuerzo".
  function interpretarFrase(texto, opciones) {
    const PEGA = "\u0001";
    const protegido = String(texto || "")
      .replace(/\b(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s+y\s+(un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/gi, "$1" + PEGA + "$2")
      .replace(/\s+y\s+(medio|media)\b/gi, PEGA + "$1");
    const partes = protegido.split(/\s*(?:;|\n|\s+y\s+(?:tambien\s+|después\s+|despues\s+|ademas\s+|además\s+)?|\s+tambien\s+|\s+también\s+|\s+ademas\s+|\s+además\s+|,\s+)\s*/i).filter(p => p && p.trim())
      .map(p => p.split(PEGA).join(" y "));
    // Volver a unir los pedazos que no traen monto propio ("pan y leche 3 mil").
    const grupos = [];
    let pendiente = "";
    partes.forEach(p => {
      const cand = pendiente ? pendiente + " y " + p : p;
      if (interpretarUna(p, opciones) || interpretarUna(cand, opciones)) {
        // si el pedazo solo no tiene monto pero unido sí, va unido
        grupos.push(interpretarUna(p, opciones) && !pendiente ? p : cand);
        pendiente = "";
      } else pendiente = cand;
    });
    if (pendiente && grupos.length) grupos[grupos.length - 1] += " " + pendiente;
    let res = grupos.map(g => interpretarUna(g, opciones)).filter(Boolean);
    if (res.length <= 1) {
      const uno = interpretarUna(texto, opciones);
      res = uno ? [uno] : [];
    } else {
      // Una fecha dicha una sola vez vale para todos ("ayer gasté X en A y Z en B").
      const general = extraerFechaHablada(norm(texto), (opciones && opciones.hoy) || new Date()).fecha;
      const esIng = RE_INGRESO.test(norm(grupos[0]));
      if (general) res.forEach(r => { r.fecha = general; });
      if (!esIng) res.forEach((r, i) => { if (i > 0 && !RE_INGRESO.test(norm(grupos[i]))) r.tipo = "Egreso"; });
    }
    return res;
  }

  // ------------------------------------------------------------ Comprobante
  const RE_IMPORTE = /\$?\s?-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\$?\s?-?\d+[.,]\d{2}(?!\d)|\$\s?\d+/g;
  const RE_FECHA_NUM = /(?<!\d)(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?!\d)/;
  const RE_FECHA_TXT = /(?<!\d)(\d{1,2})\s*(?:de\s+|[\/\-. ])\s*(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t|tiembre)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\.?\s*(?:de\s+|del\s+|[\/\-. ])?\s*(\d{4}|\d{2})?(?!\d)/;

  function buscarFecha(lineaNorm, hoy) {
    let m = lineaNorm.match(RE_FECHA_NUM);
    if (m && +m[2] >= 1 && +m[2] <= 12) return armarFecha(+m[1], +m[2] - 1, +m[3], hoy);
    m = lineaNorm.match(RE_FECHA_TXT);
    if (m) return armarFecha(+m[1], MESES[m[2]], m[3] ? +m[3] : null, hoy);
    return null;
  }

  // Texto de un ticket, factura o comprobante de transferencia -> un movimiento sugerido.
  function interpretarComprobante(texto, opciones) {
    const o = opciones || {}, hoy = o.hoy || new Date();
    const lineas = String(texto || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const importesDe = l => (l.match(RE_IMPORTE) || []).map(parseMonto).filter(v => !isNaN(v) && v > 0 && v < 1e10);

    let monto = null;
    // 1) líneas que dicen TOTAL / IMPORTE (no subtotal). Si el número está en la línea siguiente, también vale.
    const candidatos = [];
    lineas.forEach((l, i) => {
      const n = norm(l);
      if (/subtotal|sub total|total iva|iva total|total descuento/.test(n)) return;
      if (/\btotal\b|importe|monto|a pagar|transferiste|enviaste|pagaste|le pagaste|pago de/.test(n)) {
        let v = importesDe(l);
        if (!v.length && lineas[i + 1]) v = importesDe(lineas[i + 1]);
        if (v.length) candidatos.push({ v: Math.max(...v), total: /\btotal\b/.test(n) });
      }
    });
    if (candidatos.length) {
      const tot = candidatos.filter(c => c.total);
      monto = Math.max(...(tot.length ? tot : candidatos).map(c => c.v));
    } else {
      // 2) si no, el importe más grande que parezca dinero (con decimales o con $)
      const todos = lineas.filter(l => !/cuit|cuil|cbu|cvu|dni|tel|operacion|comprobante n|nro|numero|codigo/i.test(norm(l))).flatMap(importesDe);
      if (todos.length) monto = Math.max(...todos);
    }

    let fecha = null;
    for (const l of lineas) { fecha = buscarFecha(norm(l), hoy); if (fecha) break; }

    // Descripción: destinatario de una transferencia, o el nombre del comercio (primera línea "con letras").
    let descripcion = "";
    const idxPara = lineas.findIndex(l => /^(para|destinatario|a nombre de|beneficiario|titular)\b[:\s]*/i.test(norm(l)));
    if (idxPara >= 0) {
      let nombre = lineas[idxPara].replace(/^[^\s:]+(?:\s+nombre\s+de)?[:\s]*/i, "").trim();
      if (!nombre && lineas[idxPara + 1]) nombre = lineas[idxPara + 1];
      if (nombre) descripcion = "Transferencia a " + nombre;
    }
    if (!descripcion) {
      const generico = /factura|ticket|tique|comprobante|original|duplicado|cuit|iva|responsable|fecha|hora|www\.|http|consumidor final|codigo|^[\W\d]+$/;
      const l = lineas.find(x => (x.match(/[a-záéíóúñ]/gi) || []).length >= 3 && !generico.test(norm(x)));
      if (l) descripcion = l.replace(/\s{2,}/g, " ").slice(0, 60);
    }
    descripcion = descripcion.toLowerCase().replace(/(^|\s)([a-záéíóúñ])/g, (m, a, b) => a + b.toUpperCase())
      .replace(/^Transferencia A /, "Transferencia a ");
    return {
      tipo: "Egreso",
      descripcion,
      monto: monto != null ? redondear(monto) : null,
      categoria: adivinarCategoria(descripcion + " " + lineas.slice(0, 6).join(" "), o.categorias),
      fecha: fecha || isoDe(hoy)
    };
  }

  // Renglones de un ticket (plato + precio) para repartir una cuenta por ítems.
  function interpretarItems(texto) {
    const fuera = /total|subtotal|\biva\b|efectivo|vuelto|cambio|tarjeta|debito|credito|cuit|fecha|hora|propina|descuento|recargo|pago|saldo|neto|gravado|mesa|mozo|cubierto(?!s)/;
    const items = [];
    String(texto || "").split(/\r?\n/).forEach(l => {
      const linea = l.trim(), n = norm(linea);
      if (!linea || fuera.test(n)) return;
      const imp = linea.match(RE_IMPORTE);
      if (!imp) return;
      const monto = parseMonto(imp[imp.length - 1]);
      let nombre = linea.slice(0, linea.lastIndexOf(imp[imp.length - 1]))
        .replace(RE_IMPORTE, " ").replace(/^\s*\d+\s*[xX*]?\s+/, "").replace(/[^\wáéíóúñÁÉÍÓÚÑ ./&'-]+/g, " ").replace(/\s{2,}/g, " ").trim();
      if (isNaN(monto) || monto <= 0 || nombre.replace(/[^a-záéíóúñ]/gi, "").length < 2) return;
      items.push({ nombre: capitalizar(nombre.toLowerCase()).slice(0, 50), monto: redondear(monto) });
    });
    return items;
  }

  // Calcula cuánto le toca a cada uno según los ítems asignados (+ propina proporcional).
  // items: [{monto, quienes:[ids]}]  ->  {reparto:{id:monto}, total, sinAsignar}
  function repartirPorItems(items, propina) {
    const cent = {}; let total = 0, sinAsignar = 0;
    (items || []).forEach(it => {
      const m = Number(it.monto) || 0;
      if (m <= 0) return;
      if (!it.quienes || !it.quienes.length) { sinAsignar = redondear(sinAsignar + m); return; }
      total += m;
      const r = repartirIgual(m, it.quienes);
      Object.keys(r).forEach(id => { cent[id] = (cent[id] || 0) + Math.round(r[id] * 100); });
    });
    const prop = Number(propina) || 0, ids = Object.keys(cent), base = Math.round(total * 100);
    if (prop > 0 && base > 0) {
      const pc = Math.round(prop * 100); let dado = 0;
      ids.forEach((id, i) => {
        const x = i === ids.length - 1 ? pc - dado : Math.round(pc * cent[id] / base);
        dado += x; cent[id] += x;
      });
      total += prop;
    }
    const reparto = {}; ids.forEach(id => { reparto[id] = cent[id] / 100; });
    return { reparto, total: redondear(total), sinAsignar };
  }

  // ------------------------------------------------------ Resumen de tarjeta
  // Importes con formato argentino (1.234,56 o 1234,56). No toma porcentajes ni tasas.
  const RE_IMPORTE_RES = /(?<![\d.,])-?\s?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}-?(?![\d.,]*\d|\s?%)/g;
  const RE_OMITIR = /saldo anterior|saldo actual|saldo pendiente|saldo total|su pago|pago en pesos|pago en dolares|pago minimo|pago min\b|total a pagar|total consumos|total del periodo|total tarjeta|\btotal(es)?\b|limite|tasa nominal|tasa efectiva|\btna\b|\btea\b|\btem\b|\bcft|vencimiento|proximo cierre|proximo vto|cierre actual|cierre anterior|subtotal|credito disponible|plan v|pagina \d|hoja \d|debitaremos|puntos|puntaje|cuotas de \$|cuotas a vencer|financiable/;
  const RE_CARGO = /impuesto|imp\.? ?de ?sellos|\biva\b|percep|\bper\.? ?rg\b|\brg \d{4}|interes|comision|seguro de vida|cargo|db\.? ?rg|iibb|ing\.? brutos|mantenimiento|renovacion/;
  // Compra en el exterior con el importe original entre paréntesis: "(BRA,BRL, 188,33)"
  const RE_EXTERIOR = /\(\s?[A-Z]{3}\s?,\s?[A-Z]{3}\s?,/;
  const RE_MONEDA_EXT = /\b(usd|brl|eur|clp|uyu|pyg|mxn|gbp|cop|pen|bob)\b/;

  // Lista de líneas de texto de un resumen -> renglones detectados.
  // Cada uno: {fecha, descripcion, monto, categoria, tipo, moneda, clase, incluir, nota}
  //   clase: "consumo" | "cargo" (impuestos, intereses) | "devolucion"
  // opciones.descartadas / opciones.totales: listas que se completan para mostrar al usuario.
  // opciones.banco: se completa con {pesos, usd} del renglón "Total Consumos" si aparece.
  function interpretarResumen(lineas, opciones) {
    const o = opciones || {}, hoy = o.hoy || new Date();
    const res = [];
    let ultimaFecha = null;
    const limpias = (lineas || []).map(c => String(c || "").replace(/\s+/g, " ").trim());
    // Hay resúmenes (Visa Banco Nación, entre otros) con DOS columnas de importe en cada
    // renglón: PESOS y DOLAR. Una de las dos viene en 0,00.
    const dosColumnas = limpias.some(l => /\bpesos\s+d[oó]lar(es)?\b/i.test(l));
    // Fecha de cierre del resumen: se usa para los impuestos que vienen sin fecha.
    let fechaCierre = null;
    limpias.some(l => /estado de cuenta al|cierre actual/i.test(l) && (fechaCierre = buscarFecha(norm(l), hoy)));

    // Fecha de vencimiento (cuándo se paga): en la misma línea o en la de abajo del título.
    if (o.banco) limpias.some((l, i) => {
      const n = norm(l);
      if (!/^vencimiento( actual)?\b/.test(n) || /anterior|proximo/.test(n.slice(0, 24))) return false;
      const sig = limpias[i + 1] || "";
      const f = buscarFecha(n.slice(0, 40), hoy) || (/^\d{1,2}[\s\/\-.]/.test(sig) ? buscarFecha(norm(sig).slice(0, 14), hoy) : null);
      if (f) o.banco.vencimiento = f;
      return !!f;
    });

    limpias.forEach(cruda => {
      // Al leer un PDF, la app marca en qué columna (PESOS o DOLAR) está el último importe.
      const marca = cruda.match(/\s?«(USD|ARS)»$/);
      const linea = marca ? cruda.slice(0, marca.index).trim() : cruda;
      const columna = marca ? marca[1] : null;
      if (linea.length < 8) return;
      const n = norm(linea);
      const importes = linea.match(RE_IMPORTE_RES);
      if (!importes) return;
      if (RE_OMITIR.test(n)) {
        // Totales y saldos que imprime el banco: sirven para comparar con lo leído.
        if (/total consumos|saldo actual|saldo anterior|compras anteriores|su pago|pago minimo/.test(n) && !/plan v/.test(n) && linea.length < 130) {
          if (o.totales) o.totales.push(linea);
          // Datos para verificar el saldo a pagar: saldo anterior - pagos + consumos + impuestos.
          if (o.banco) {
            let mm;
            if (o.banco.saldoAnterior == null && (mm = linea.match(/(?:saldo anterior|compras anteriores)\D*?(-?[\d.]+,\d{2})/i))) o.banco.saldoAnterior = parseMonto(mm[1]);
            if (o.banco.saldoActual == null && (mm = linea.match(/saldo actual\D*?(-?[\d.]+,\d{2})/i))) o.banco.saldoActual = parseMonto(mm[1]);
            if (/su pago/.test(n) && /^\D{0,3}\d{1,2}[.\/-]/.test(linea) && !(importes.length === 1 && columna === "USD") && !/u\$s|dolar/.test(n)) {
              const v = importes.map(parseMonto);
              o.banco.pagos = redondear((o.banco.pagos || 0) + Math.abs(dosColumnas ? v[0] : v[v.length - 1]));
            }
          }
          if (o.banco && /total consumos/.test(n) && importes.length >= (dosColumnas ? 2 : 1)) {
            const v = importes.map(parseMonto);
            o.banco.pesos = redondear((o.banco.pesos || 0) + (dosColumnas ? v[v.length - 2] : v[v.length - 1]));
            if (dosColumnas) o.banco.usd = redondear((o.banco.usd || 0) + v[v.length - 1]);
          }
        }
        return;
      }

      // Fecha al principio de la línea
      let fecha = null, resto = linea;
      const inicio = n.slice(0, 24);
      let m = inicio.match(/^\D{0,3}(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{4}|\d{2}))?(?!\d|,)/);
      if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) {
        fecha = armarFecha(+m[1], +m[2] - 1, m[3] ? +m[3] : null, hoy);
        resto = linea.slice(m[0].length);
      } else if ((m = inicio.match(/^\D{0,3}(\d{1,2})[\s\/\-.]{1,2}(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?:[\s\/\-.]{1,2}(\d{4}|\d{2})(?!\d|[.,]\d))?/))) {
        fecha = armarFecha(+m[1], MESES[m[2]], m[3] ? +m[3] : null, hoy);
        resto = linea.slice(m[0].length);
      }
      const cargoPorTexto = RE_CARGO.test(n);
      const sinFechaCargo = !fecha && cargoPorTexto && linea.length < (dosColumnas ? 60 : 90);
      // Renglón con importe pero sin fecha reconocible: se guarda aparte para que
      // el usuario pueda sumarlo a mano si era un consumo.
      const descartar = () => {
        if (o.descartadas && linea.replace(RE_IMPORTE_RES, "").replace(/[^a-záéíóúñ]/gi, "").length >= 4)
          o.descartadas.push({ texto: linea, fecha: ultimaFecha, importe: importes[importes.length - 1] });
      };
      if (!fecha && !sinFechaCargo) { descartar(); return; }
      if (fecha) ultimaFecha = fecha;

      // ¿Cuál es el importe y en qué moneda?
      const valores = importes.map(parseMonto);
      const ult = valores[valores.length - 1], ant = valores.length > 1 ? valores[valores.length - 2] : null;
      let valor, moneda, otro = null;
      if (ant != null && (ult === 0) !== (ant === 0) && (dosColumnas || ult === 0)) {
        // Dos columnas en el renglón y una en cero (Visa): "12.345,67 0,00" o "0,00 9,95"
        if (ult === 0) { valor = ant; moneda = "ARS"; } else { valor = ult; moneda = "USD"; }
      } else if (RE_EXTERIOR.test(linea)) {
        valor = ult; moneda = "USD";              // "(BRA,BRL, 188,33) 00250 34,60" (Mastercard)
      } else if (dosColumnas && sinFechaCargo && ant != null && ult !== 0 && ant !== 0) {
        valor = ant; moneda = "ARS"; otro = ult;  // impuesto con parte en pesos y parte en dólares
      } else if (dosColumnas && ant != null && ult !== 0 && ant !== 0) {
        descartar(); return;                      // dos importes y no se sabe cuál es: no es un consumo
      } else if (columna) {
        valor = ult; moneda = columna;
      } else {
        valor = ult;
        moneda = !dosColumnas && (/u\$s|us\$|dolar/.test(n) || RE_MONEDA_EXT.test(n)) ? "USD" : "ARS";
      }
      if (isNaN(valor) || valor === 0) return;
      const negativo = valor < 0;
      if (negativo && /\bpago\b|\bgracias\b/.test(n)) return;      // un pago de la tarjeta, no un consumo

      // Descripción: lo que queda entre la fecha y el primer importe.
      let desc = resto;
      const pos = desc.indexOf(importes[0].trim());
      if (pos > 0) desc = desc.slice(0, pos);
      let cuota = "";
      const mc = desc.match(/\bC(?:UOTA)?\.?\s?(\d{1,2})\s?\/\s?(\d{1,2})\b/i) || desc.match(/(\d{1,2})\s?\/\s?(\d{1,2})\s*$/);
      if (mc && +mc[1] <= +mc[2] && +mc[2] <= 60) { cuota = ` (cuota ${+mc[1]}/${+mc[2]})`; desc = desc.replace(mc[0], " "); }
      desc = desc.replace(/^[\s*\-:]+/, "")
        .replace(/^\d{4,}\*?\s+/, "")            // nro. de cupón al principio
        .replace(/\s+\d{4,}\*?\s*$/, "")         // nro. de cupón al final
        .replace(/\s*\(\s?[A-Z]{3}\s?,\s?[A-Z]{3}\s?,?\s*$/, "")   // "(BRA,BRL," de las compras en el exterior
        .replace(/^DLO?\*/i, "")                 // prefijo del procesador de pagos (dLocal)
        .replace(/[*_|]+/g, " ").replace(/\s{2,}/g, " ").trim()
        .replace(/[\s($:\-]+$/, "").replace(/\s+P$/, "")                       // "IMPUESTO DE SELLOS P $"
        .replace(/\s+(usd|brl|eur|clp|uyu|pyg|mxn|gbp|cop|pen|bob)$/i, "")     // moneda original de la compra
        .trim();
      if (desc.replace(/[^a-záéíóúñ]/gi, "").length < 2) {
        if (!sinFechaCargo) { descartar(); return; }
        desc = linea.replace(RE_IMPORTE_RES, "").trim();
      }

      const clase = cargoPorTexto ? "cargo" : negativo ? "devolucion" : "consumo";
      const item = {
        fecha: fecha || fechaCierre || ultimaFecha || isoDe(hoy),
        descripcion: ((negativo ? "Devolución: " : "") + capitalizar(desc.toLowerCase()) + cuota).slice(0, 80),
        monto: redondear(Math.abs(valor)),
        categoria: clase === "cargo" ? "Impuestos" : adivinarCategoria(desc, o.categorias),
        tipo: negativo ? "Ingreso" : "Egreso",
        moneda, clase,
        incluir: true,
        nota: negativo ? "Devolución" : moneda === "USD" ? "En dólares" : ""
      };
      res.push(item);
      if (otro) res.push({ ...item, monto: redondear(Math.abs(otro)), moneda: "USD", nota: "En dólares" });
    });
    return res;
  }

  // ------------------------------------------------------------------ Grupos
  // Reparte un monto en partes iguales entre ids, al centavo (el resto se reparte de a 1 centavo).
  function repartirIgual(monto, ids) {
    const r = {};
    if (!ids.length) return r;
    const cent = Math.round(monto * 100), base = Math.floor(cent / ids.length);
    let sobra = cent - base * ids.length;
    ids.forEach(id => { r[id] = (base + (sobra-- > 0 ? 1 : 0)) / 100; });
    return r;
  }

  // gastos: [{monto, pagado_por, reparto:{idMiembro: monto}}]  ->  {idMiembro: saldo}
  // Saldo positivo = le deben. Negativo = debe.
  function calcularSaldos(miembros, gastos) {
    const s = {};
    (miembros || []).forEach(m => { s[m.id] = 0; });
    (gastos || []).forEach(g => {
      const rep = g.reparto || {};
      const suma = Object.values(rep).reduce((a, b) => a + (Number(b) || 0), 0);
      s[g.pagado_por] = (s[g.pagado_por] || 0) + suma;
      Object.keys(rep).forEach(id => { s[id] = (s[id] || 0) - (Number(rep[id]) || 0); });
    });
    Object.keys(s).forEach(k => { s[k] = redondear(s[k]); });
    return s;
  }

  // Devuelve la menor cantidad razonable de pagos para saldar todo: [{de, para, monto}]
  function simplificarDeudas(saldos) {
    const deud = [], acre = [];
    Object.keys(saldos).forEach(id => {
      const c = Math.round(saldos[id] * 100);
      if (c < 0) deud.push({ id, c: -c }); else if (c > 0) acre.push({ id, c });
    });
    deud.sort((a, b) => b.c - a.c); acre.sort((a, b) => b.c - a.c);
    const pagos = [];
    let i = 0, j = 0;
    while (i < deud.length && j < acre.length) {
      const x = Math.min(deud[i].c, acre[j].c);
      if (x > 0) pagos.push({ de: deud[i].id, para: acre[j].id, monto: x / 100 });
      deud[i].c -= x; acre[j].c -= x;
      if (deud[i].c === 0) i++;
      if (acre[j].c === 0) j++;
    }
    return pagos;
  }

  const api = { parseMonto, adivinarCategoria, interpretarFrase, interpretarUna, interpretarComprobante,
    interpretarResumen, interpretarItems, repartirPorItems, repartirIgual, calcularSaldos, simplificarDeudas, CATEGORIAS_BASE, isoDe, norm };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Interprete = api;
})(typeof self !== "undefined" ? self : this);
