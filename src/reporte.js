import { createHash, randomBytes } from 'node:crypto';
import { access, appendFile, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { etiquetaPeriodo, etiquetaRango } from './fechas.js';
import { hiloDe } from './agente.js';
import { BASE_CSS, FLECHA as FLECHA_VOLVER } from './estilos.js';
import { recurso } from './recursos.js';

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

// Escapa primero y despues convierte; el markdown nunca introduce texto sin escapar.
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// "[2026-11-09 09:12]" (la cita de cada tarea; a veces llega sin corchetes) pasa a ser una etiqueta legible.
// Una fecha imposible se deja tal cual.
function conCitas(texto) {
  return texto.replace(/\[?\b(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})\b\]?/g, (entero, a, m, d, h, min) => {
    const mes = Number(m); const dia = Number(d);
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || Number(h) > 23 || Number(min) > 59) return entero;
    return `<time class="cita" datetime="${a}-${m}-${d}T${h}:${min}">${dia} ${MES_CORTO[mes - 1]}, ${h}:${min}</time>`;
  });
}

// Negritas (**así**) y cursivas (*así*) del resumen, más las citas de fecha. El texto ya viene escapado.
function enLinea(texto) {
  return conCitas(texto)
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, '$1<em>$2</em>');
}

// Quién escribió en la conversación, el más activo primero. Los nombres genéricos ("Alguien") no cuentan; el dueño sale como «Tú».
function participantesDe(conversacion = []) {
  const cuenta = new Map();
  for (const m of conversacion) {
    const nombre = m.propio ? 'Tú' : String(m.quien ?? '').trim();
    if (!nombre || (!m.propio && GENERICOS.has(nombre.toLowerCase()))) continue;
    const previo = cuenta.get(nombre) ?? { total: 0, jid: '' };
    cuenta.set(nombre, { total: previo.total + 1, jid: previo.jid || (m.propio ? '' : String(m.autor ?? '')) });
  }
  return [...cuenta].map(([nombre, { total, jid }]) => ({ nombre, total, jid })).sort((a, b) => b.total - a.total);
}

// Marca los nombres de los participantes dentro de un texto ya escapado, solo como palabra completa.
function resaltarPersonas(texto, nombres) {
  const lista = nombres.filter((n) => n !== 'Tú' && /[\p{L}]{3,}/u.test(n)).map(escaparHtml).sort((a, b) => b.length - a.length);
  if (lista.length === 0) return texto;
  const alternativas = lista.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return texto.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${alternativas})(?![\\p{L}\\p{N}])`, 'gu'), '<span class="persona">$1</span>');
}

// nombre: el del chat; reemplaza los nombres genéricos que a veces deja el resumen ("contacto", "alguien del grupo").
const GENERICOS = new Set(['', 'contacto', 'el contacto', 'alguien', 'alguien del grupo', 'otro', 'otra persona']);
function quienPidio(quien, nombre) {
  const q = String(quien ?? '').trim();
  const k = q.toLowerCase();
  if (k === 'yo' || k === 'tú' || k === 'tu') return 'Tú';
  return GENERICOS.has(k) ? String(nombre ?? '') : q;
}

// "15 dic, 08:06" como <time>; una fecha que no se entiende se deja como texto.
function momento(cuando) {
  const c = conCitas(escaparHtml(cuando));
  return c.startsWith('<time') ? c.replace(' class="cita"', '') : c;
}

// La conversación de alrededor de un mensaje, plegada: mensajes, miniaturas de las imágenes guardadas y audios transcritos.
function hiloHtml(conversacion, mensajeId, opciones) {
  const hilo = hiloDe(conversacion, mensajeId, opciones);
  if (hilo.length === 0) return '';
  const hora = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const filas = hilo.map((m) => {
    let cuerpo = '';
    if (m.tipo === 'imagen') {
      cuerpo = m.archivo && m.mediaId
        ? `<a href="/medios/${encodeURIComponent(m.mediaId)}" target="_blank" rel="noopener"><img class="miniatura" src="/medios/${encodeURIComponent(m.mediaId)}" alt="${escaparHtml(m.textoMedia || 'Imagen')}" loading="lazy"></a>`
        : '<em>imagen no disponible</em>';
      if (m.texto) cuerpo += ` ${escaparHtml(m.texto)}`;
      if (m.textoMedia) cuerpo += `<span class="descripcion">${escaparHtml(m.textoMedia)}</span>`;
    } else if (m.tipo === 'audio') {
      cuerpo = `<em>audio</em> ${m.textoMedia ? escaparHtml(m.textoMedia) : 'sin transcripción'}`;
    } else cuerpo = escaparHtml(m.texto);
    return `<li${m.id === mensajeId ? ' class="principal"' : ''}><span class="quien">${escaparHtml(m.quien)}</span> <time datetime="${escaparHtml(m.fecha)}">${hora(m.fecha)}</time><div class="texto-hilo">${cuerpo}</div></li>`;
  });
  return `<details class="hilo"><summary>Ver la conversación alrededor (${hilo.length} ${hilo.length === 1 ? 'mensaje' : 'mensajes'})</summary><ol class="hilo-lista">${filas.join('')}</ol></details>\n`;
}

// Resumen estructurado { panorama, tareas, temas, personal } en dos paneles (pestañas): Resumen (de qué trata, temas de
// trabajo y personal) y Tareas (lista de acción: casilla, qué hacer, quién y cuándo; el detalle va plegado).
// enlace: la conversación del mismo periodo; con msg=<id> abre en ese mensaje.
// paqueteId: con él, cada tarea ofrece copiarse sola para una IA (/reportes/<id>.md?tarea=N).
export function resumenAHtml({ panorama, tareas, temas, personal }, nombre = '', enlace = '', conversacion = [], paqueteId = '') {
  const nombres = participantesDe(conversacion).map((p) => p.nombre);
  const texto = (s) => enLinea(resaltarPersonas(escaparHtml(s), nombres));
  const ver = (id, que) => (enlace
    ? `<a class="ver-mensaje" href="${escaparHtml(enlace + (id ? `&msg=${encodeURIComponent(id)}` : ''))}" aria-label="Ver en la conversación: ${escaparHtml(que)}">Ver en la conversación</a>`
    : '');
  const fila = (t, i) => {
    const quien = quienPidio(t.quien, nombre);
    const cuando = t.cuando ? momento(t.cuando) : '';
    const de = quien === 'Tú' ? 'Lo pediste tú' : quien ? `Te lo pidió <strong>${escaparHtml(quien)}</strong>` : '';
    const origen = [de, cuando, ver(t.mensajeId, t.tarea)].filter(Boolean).join(' · ');
    const detalle = [
      t.contexto ? `<p class="contexto">${texto(t.contexto)}</p>\n` : '',
      t.plazo ? `<p class="plazo"><strong>Plazo:</strong> ${escaparHtml(t.plazo)}</p>\n` : '',
      t.entregable ? `<p class="entrega"><strong>Entregable:</strong> ${escaparHtml(t.entregable)}</p>\n` : '',
      t.requisitos?.length ? `<ul class="requisitos">${t.requisitos.map((x) => `<li>${escaparHtml(x)}</li>`).join('')}</ul>\n` : '',
      t.mensaje ? `<q class="mensaje">${escaparHtml(t.mensaje)}</q>\n` : '',
      hiloHtml(conversacion, t.mensajeId),
    ].join('');
    const copiar = paqueteId
      ? `<p class="tarea-acciones"><button type="button" class="copiar-tarea" data-url="/reportes/${escaparHtml(paqueteId)}.md?tarea=${i + 1}">Copiar esta tarea para IA</button></p>\n`
      : '';
    return `<li class="tarea-fila">
<label class="casilla"><input type="checkbox" class="hecha" data-n="${i}" aria-label="Marcar como hecha: ${escaparHtml(t.tarea)}"></label>
<div class="tarea-cuerpo">
<p class="tarea">${escaparHtml(t.tarea)}</p>
${origen ? `<p class="origen">${origen}</p>\n` : ''}${detalle ? `<details class="detalle-tarea"><summary>Contexto y evidencia</summary>\n${detalle}</details>\n` : ''}${copiar}</div>
</li>`;
  };
  const bloqueTareas = tareas.length === 0
    ? '<p class="ninguna">Ninguna tarea en este periodo.</p>'
    : `<ul class="tareas">
${tareas.map(fila).join('\n')}
</ul>`;
  const lista = (items, vacio) => (items.length === 0
    ? `<p class="ninguna">${vacio}</p>`
    : `<ul class="temas">${items.map((x) => `<li>${x.titulo ? `<strong>${escaparHtml(x.titulo)}</strong>` : ''}${x.detalle ? `<p>${texto(x.detalle)}</p>` : ''}${enlace ? `<p class="origen">${ver(x.mensajeId, x.titulo || x.detalle)}</p>` : ''}</li>`).join('')}</ul>`);
  const bloquePanorama = panorama ? `<section class="panorama"><h2>De qué trata</h2><p>${texto(panorama)}</p></section>\n` : '';
  return `<section class="panel" id="panel-resumen" role="tabpanel" aria-labelledby="tab-resumen">
${bloquePanorama}<div class="columnas">
<section class="columna"><h2>Temas de trabajo <span class="cuenta">${temas.length}</span></h2>${lista(temas, 'Sin temas de trabajo.')}</section>
<section class="columna"><h2>Personal <span class="cuenta">${personal.length}</span></h2>${lista(personal, 'Nada personal.')}</section>
</div>
</section>
<section class="panel" id="panel-tareas" role="tabpanel" aria-labelledby="tab-tareas">
<h2>Lo que te pidieron <span class="cuenta">${tareas.length}</span> <span class="cuenta" data-hechas aria-live="polite"></span></h2>
${bloqueTareas}</section>`;
}

export function markdownAHtml(md) {
  const salida = [];
  let lista = false;
  let parrafo = [];
  const cerrarLista = () => { if (lista) { salida.push('</ul>'); lista = false; } };
  const cerrarParrafo = () => {
    if (parrafo.length) { salida.push(`<p>${enLinea(parrafo.join(' '))}</p>`); parrafo = []; }
  };
  for (const cruda of escaparHtml(md).split(/\r?\n/)) {
    const linea = cruda.trim();
    let m;
    if (!linea) { cerrarLista(); cerrarParrafo(); }
    else if ((m = linea.match(/^###\s+(.*)$/))) { cerrarLista(); cerrarParrafo(); salida.push(`<h3>${m[1]}</h3>`); }
    else if ((m = linea.match(/^##\s+(.*)$/))) { cerrarLista(); cerrarParrafo(); salida.push(`<h2>${m[1]}</h2>`); }
    else if ((m = linea.match(/^[-*]\s+(.*)$/))) {
      cerrarParrafo();
      if (!lista) { salida.push('<ul>'); lista = true; }
      salida.push(`<li>${enLinea(m[1])}</li>`);
    } else { cerrarLista(); parrafo.push(linea); }
  }
  cerrarLista();
  cerrarParrafo();
  return salida.join('');
}

const CSS = BASE_CSS + recurso('reporte.css');


// Pestañas (Resumen / Tareas), casillas de tareas hechas (se recuerdan en este navegador) y copiar texto para una IA.
// Sin JavaScript se ven todos los paneles seguidos y las casillas simplemente no se recuerdan.
const JS_REPORTE = recurso('reporte.js').trimStart();

// mensajes: cuántos mensajes se resumieron. Con 0 no hay resumen y se explica por qué.
export function renderReporte({ chat, nombre, desde, hasta, markdown, resumen, mensajes, guardados, version, enlaceConversacion, aviso, conversacion, paqueteId }) {
  const titulo = escaparHtml(nombre || chat || 'Resumen');
  const periodo = escaparHtml(etiquetaPeriodo(desde, hasta));
  const resumenCuenta = resumen ? ` · ${resumen.tareas.length} ${resumen.tareas.length === 1 ? 'tarea' : 'tareas'} · ${resumen.temas.length} ${resumen.temas.length === 1 ? 'tema' : 'temas'} · ${resumen.personal.length} personal` : '';
  const cuenta = Number.isInteger(mensajes) ? `${mensajes} ${mensajes === 1 ? 'mensaje' : 'mensajes'}${mensajes > 0 ? resumenCuenta : ''}` : '';
  const vacio = mensajes === 0;
  const desdeVigilar = guardados?.primero && guardados?.ultimo
    ? `Este chat tiene mensajes guardados ${escaparHtml(etiquetaRango(guardados.primero, guardados.ultimo))}. Prueba con otro periodo.`
    : 'Todavía no hay ningún mensaje guardado de este chat. Los que lleguen se guardan solos.';
  const conPaquete = paqueteId && resumen && !vacio;
  const cuerpo = vacio
    ? `<div class="vacio"><p><strong>No hay mensajes guardados de este chat en ese periodo.</strong></p><p>${desdeVigilar}</p></div>`
    : resumen ? resumenAHtml(resumen, nombre || '', enlaceConversacion || '', conversacion || [], conPaquete ? paqueteId : '') : markdownAHtml(markdown);
  const gente = participantesDe(conversacion);
  const participantes = resumen && !vacio && gente.length > 0
    ? `<ul class="participantes" aria-label="Participantes">${gente.slice(0, 8).map((p) => `<li><span class="persona">${escaparHtml(p.nombre)}</span> <b>${p.total}</b>${p.jid ? `<button type="button" class="renombrar" data-jid="${escaparHtml(p.jid)}" data-nombre="${escaparHtml(p.nombre)}" aria-label="Poner nombre a ${escaparHtml(p.nombre)}">Renombrar</button>` : ''}</li>`).join('')}${gente.length > 8 ? `<li class="mas">+${gente.length - 8} más</li>` : ''}</ul>`
    : '';
  const herramientas = conPaquete ? `<div class="herramientas"><button type="button" class="copiar" data-url="/reportes/${escaparHtml(paqueteId)}.md">Copiar para IA</button><a class="descargar" href="/reportes/${escaparHtml(paqueteId)}.zip" download>Descargar .zip</a><p role="status" aria-live="polite" data-estado></p></div>` : '';
  const verConversacion = enlaceConversacion ? `<a class="pestana" href="${escaparHtml(enlaceConversacion)}">Conversación</a>` : '';
  const pestanas = resumen && !vacio
    ? `<div class="barra-pestanas"><div class="pestanas" role="tablist" aria-label="Secciones del resumen"><button type="button" role="tab" id="tab-resumen" aria-selected="true" aria-controls="panel-resumen">Resumen</button><button type="button" role="tab" id="tab-tareas" aria-selected="false" aria-controls="panel-tareas">Tareas <span class="cuenta">${resumen.tareas.length}</span></button></div>${verConversacion}</div>\n`
    : (verConversacion ? `<div class="barra-pestanas">${verConversacion}</div>\n` : '');
  const pie = version ? `<footer class="pie">Ajolote v${escaparHtml(version)} · Desarrollado por JP</footer>` : '';
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${titulo}</title>
<style>${CSS}</style>
</head>
<body>
<div class="pagina${resumen && !vacio ? ' ancha' : ''}">
<a class="volver" href="/">${FLECHA_VOLVER}Volver al panel</a>
<header>
<h1>${titulo}</h1>
<p class="meta">${periodo}</p>
${cuenta ? `<p class="meta">${cuenta}</p>` : ''}
${participantes}
${herramientas}
</header>
<main class="contenido${vacio ? ' sin-tarjeta' : ''}">
${pestanas}${aviso ? `<p class="nota">${escaparHtml(aviso)}</p>` : ''}
${cuerpo}
</main>
${resumen && !vacio ? `<script>${JS_REPORTE}</script>\n` : ''}
${pie}
</div>
</body>
</html>
`;
}

// Id de un reporte: solo minúsculas, números y guiones (es lo que acepta la ruta /reportes/:id).
export const ID_REPORTE = /^[a-z0-9-]{3,60}$/;

// Se pide antes de escribir el reporte para poder enlazarlo desde su propia conversación.
export function nuevoIdReporte() {
  return `${Date.now().toString(36)}-${randomBytes(5).toString('hex')}`;
}

export async function guardarReporte({ dir, html, id: idDado }) {
  if (idDado !== undefined && !ID_REPORTE.test(String(idDado))) throw new Error('id de reporte no válido');
  const ts = Date.now();
  const hash = createHash('sha256').update(html).update(String(ts)).digest('hex').slice(0, 10);
  const id = idDado ?? `${ts.toString(36)}-${hash}`;
  await mkdir(dir, { recursive: true });
  try {
    // Con un id dado, 'wx' evita pisar un reporte que ya existe.
    await writeFile(join(dir, `${id}.html`), html, { encoding: 'utf8', flag: idDado === undefined ? 'w' : 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error('ya existe un reporte con ese id');
    throw e;
  }
  return id;
}

// Índice de los reportes generados (uno por línea): sirve para no volver a generar, y pagar, lo que ya existe.
const INDICE = 'indice.jsonl';

export async function registrarReporte({ dir, entrada }) {
  await mkdir(dir, { recursive: true });
  await appendFile(join(dir, INDICE), `${JSON.stringify(entrada)}\n`, 'utf8');
}

// El reporte más reciente de ese chat y periodo cuyo archivo siga existiendo; null si no hay.
export async function buscarReporte({ dir, chat, desde, hasta }) {
  let texto;
  try { texto = await readFile(join(dir, INDICE), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  for (const linea of texto.split('\n').reverse()) {
    let e;
    try { e = JSON.parse(linea); } catch { continue; }
    if (!e || e.chat !== chat || e.desde !== desde || e.hasta !== hasta || !ID_REPORTE.test(String(e.id))) continue;
    if (await access(join(dir, `${e.id}.html`)).then(() => true, () => false)) return e;
  }
  return null;
}

// Borra los reportes de un chat (al eliminarlo): los que dicen de quién son sus datos y los del índice.
export async function borrarReportesDe({ dir, chats }) {
  const archivos = await readdir(dir).catch(() => []);
  const ids = new Set();
  for (const f of archivos.filter((n) => n.endsWith('.json'))) {
    const datos = await leerDatosReporte({ dir, id: f.slice(0, -5) });
    if (chats.includes(datos?.chat)) ids.add(f.slice(0, -5));
  }
  const lineas = (await readFile(join(dir, INDICE), 'utf8').catch(() => '')).split('\n').filter(Boolean);
  const quedan = lineas.filter((l) => {
    let e;
    try { e = JSON.parse(l); } catch { return true; }
    if (!chats.includes(e?.chat)) return true;
    if (ID_REPORTE.test(String(e.id))) ids.add(e.id);
    return false;
  });
  if (quedan.length !== lineas.length) await writeFile(join(dir, INDICE), quedan.map((l) => `${l}\n`).join(''), 'utf8');
  for (const id of ids) for (const ext of ['html', 'json']) await rm(join(dir, `${id}.${ext}`), { force: true });
}

// Los resúmenes guardados de un chat (en cualquiera de sus formas): de cada periodo el último, del más nuevo al más viejo.
export async function listarReportes({ dir, chats }) {
  const lineas = (await readFile(join(dir, INDICE), 'utf8').catch(() => '')).split('\n').reverse();
  const porPeriodo = new Map();
  for (const linea of lineas) {
    let e;
    try { e = JSON.parse(linea); } catch { continue; }
    const periodo = `${e?.desde} ${e?.hasta}`;
    if (!e || !chats.includes(e.chat) || porPeriodo.has(periodo) || !ID_REPORTE.test(String(e.id))) continue;
    if (await access(join(dir, `${e.id}.html`)).then(() => true, () => false)) porPeriodo.set(periodo, e);
  }
  return [...porPeriodo.values()];
}

// Datos del reporte para armar el paquete del agente (<id>.json junto al html): el resumen y la conversación
// del periodo ya con nombres, transcripciones y descripciones.
export async function guardarDatosReporte({ dir, id, datos }) {
  if (!ID_REPORTE.test(String(id))) throw new Error('id de reporte no válido');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}.json`), JSON.stringify(datos), 'utf8');
}

// null si el reporte no tiene datos guardados (los anteriores a esta función) o el id no vale.
export async function leerDatosReporte({ dir, id }) {
  if (!ID_REPORTE.test(String(id ?? ''))) return null;
  try { return JSON.parse(await readFile(join(dir, `${id}.json`), 'utf8')); } catch { return null; }
}
