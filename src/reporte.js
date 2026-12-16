import { createHash, randomBytes } from 'node:crypto';
import { access, appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { etiquetaPeriodo, etiquetaRango } from './fechas.js';
import { hiloDe } from './agente.js';
import { BASE_CSS, FLECHA as FLECHA_VOLVER, ICONO_CHAT } from './estilos.js';

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escaparHtml(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

// Escapa primero y despues convierte; el markdown nunca introduce texto sin escapar.
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// "[2026-11-09 09:12]" (la cita que el resumen pone en cada tarea) pasa a ser una etiqueta legible.
// Una fecha imposible se deja tal cual.
function conCitas(texto) {
  return texto.replace(/\[(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})\]/g, (entero, a, m, d, h, min) => {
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

// Resumen estructurado { panorama, tareas, temas, personal }: de qué trata, qué te pidieron (con contexto y el
// mensaje original) y los temas en dos columnas.
// enlace: la conversación del mismo periodo; con msg=<id> abre en ese mensaje.
export function resumenAHtml({ panorama, tareas, temas, personal }, nombre = '', enlace = '', conversacion = []) {
  const ver = (id, que) => (enlace
    ? `<a class="ver-mensaje" href="${escaparHtml(enlace + (id ? `&msg=${encodeURIComponent(id)}` : ''))}" aria-label="Ver en la conversación: ${escaparHtml(que)}">Ver en la conversación</a>`
    : '');
  const fila = (t) => {
    const quien = quienPidio(t.quien, nombre);
    const cuando = t.cuando ? momento(t.cuando) : '';
    const de = quien === 'Tú' ? 'Lo pediste tú' : quien ? `Te lo pidió <strong>${escaparHtml(quien)}</strong>` : '';
    const origen = [de, cuando, ver(t.mensajeId, t.tarea)].filter(Boolean).join(' · ');
    return `<li class="tarea-fila">
<p class="tarea">${escaparHtml(t.tarea)}</p>
${t.contexto ? `<p class="contexto">${enLinea(escaparHtml(t.contexto))}</p>\n` : ''}${t.plazo ? `<p class="plazo"><strong>Plazo:</strong> ${escaparHtml(t.plazo)}</p>\n` : ''}${t.entregable ? `<p class="entrega"><strong>Entregable:</strong> ${escaparHtml(t.entregable)}</p>\n` : ''}${t.requisitos?.length ? `<ul class="requisitos">${t.requisitos.map((x) => `<li>${escaparHtml(x)}</li>`).join('')}</ul>\n` : ''}${t.mensaje ? `<q class="mensaje">${escaparHtml(t.mensaje)}</q>\n` : ''}${origen ? `<p class="origen">${origen}</p>\n` : ''}${hiloHtml(conversacion, t.mensajeId)}</li>`;
  };
  const bloqueTareas = tareas.length === 0
    ? '<p class="ninguna">Ninguna tarea en este periodo.</p>'
    : `<ul class="tareas">
${tareas.map(fila).join('\n')}
</ul>`;
  const lista = (items, vacio) => (items.length === 0
    ? `<p class="ninguna">${vacio}</p>`
    : `<ul class="temas">${items.map((x) => `<li>${x.titulo ? `<strong>${escaparHtml(x.titulo)}</strong>` : ''}${x.detalle ? `<p>${enLinea(escaparHtml(x.detalle))}</p>` : ''}${enlace ? `<p class="origen">${ver(x.mensajeId, x.titulo || x.detalle)}</p>` : ''}</li>`).join('')}</ul>`);
  const bloquePanorama = panorama ? `<section class="panorama"><h2>De qué trata</h2><p>${enLinea(escaparHtml(panorama))}</p></section>\n` : '';
  return `${bloquePanorama}<section class="bloque-tareas"><h2>Lo que te pidieron <span class="cuenta">${tareas.length}</span></h2>
${bloqueTareas}</section>
<div class="columnas">
<section class="columna"><h2>Temas de trabajo <span class="cuenta">${temas.length}</span></h2>${lista(temas, 'Sin temas de trabajo.')}</section>
<section class="columna"><h2>Personal <span class="cuenta">${personal.length}</span></h2>${lista(personal, 'Nada personal.')}</section>
</div>`;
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

const CSS = BASE_CSS + `
.pagina.ancha{max-width:68rem}
header{margin:12px 16px 0}
h1{margin:4px 0 6px;font-size:1.5rem;line-height:1.2;letter-spacing:-.01em;overflow-wrap:anywhere}
.meta{margin:0;color:var(--suave);font-size:.95rem}
.nota{margin:12px 0 4px;padding:10px 14px;border-radius:10px;background:var(--barra);color:var(--suave);font-size:.9rem}
.contenido{margin:16px 12px 0;padding:8px 20px 20px;background:var(--sup);border-radius:12px;box-shadow:0 1px 2px rgba(11,20,26,.12)}
h2{margin:20px 0 8px;padding-top:14px;border-top:1px solid var(--borde);font-size:1.25rem;line-height:1.3}
.contenido>h2:first-child{margin-top:12px;padding-top:0;border-top:0}
h3{margin:18px 0 6px;font-size:1.05rem}
ul{margin:6px 0;padding-left:1.25rem}
li{margin:8px 0;line-height:1.5}
strong{font-weight:650}
p{margin:10px 0}
.cita{display:inline-block;padding:0 8px;border-radius:999px;background:var(--sup2);color:var(--suave);font-size:.85em;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.contenido.sin-tarjeta{padding:0;background:none;border:0}
.vacio{margin:16px 0 8px;padding:16px;background:var(--sup2);border-radius:10px}
.vacio p{margin:0 0 8px}
.vacio p:last-child{margin:0;color:var(--suave)}
.cuenta{margin-left:6px;color:var(--suave);font-size:.9rem;font-weight:500;font-variant-numeric:tabular-nums}
.panorama>h2,.bloque-tareas>h2{margin-top:12px;padding-top:0;border-top:0}
.panorama p{margin:4px 0 0;max-width:68ch}
.bloque-tareas{margin-top:8px;border-top:1px solid var(--borde)}
.bloque-tareas>h2{margin-top:20px}
.panorama+.bloque-tareas>h2{margin-top:20px}
ul.tareas{list-style:none;margin:4px 0 0;padding:0}
.tarea-fila{margin:0;padding:14px 0;border-bottom:1px solid var(--borde)}
.tarea-fila:last-child{border-bottom:0}
.tarea-fila p{margin:0}
.tarea{font-weight:600;line-height:1.4}
.contexto{margin-top:4px!important;max-width:68ch}
.mensaje{display:block;margin-top:8px;padding:8px 12px;max-width:68ch;border-radius:10px;background:var(--sup2);color:var(--suave);font-size:.95rem;overflow-wrap:anywhere}
.mensaje::before{content:"“"}.mensaje::after{content:"”"}
.origen{margin-top:6px!important;color:var(--suave);font-size:.9rem;font-variant-numeric:tabular-nums}
.ver-mensaje{color:var(--acento);font-weight:600;text-decoration:none;white-space:nowrap}
.ver-mensaje:hover{text-decoration:underline}
.ver-mensaje:focus-visible{outline:2px solid var(--acento);outline-offset:2px;border-radius:4px}
.origen strong{font-weight:600;color:var(--texto)}
.plazo,.entrega{margin-top:6px!important;font-size:.95rem}
.plazo strong,.entrega strong{font-weight:600}
.requisitos{margin:6px 0 0;padding-left:1.2em;max-width:68ch;font-size:.95rem}
.requisitos li{margin:2px 0}
.hilo{margin-top:8px}
.hilo summary{display:inline-block;padding:6px 0;color:var(--acento);font-weight:600;font-size:.9rem;cursor:pointer}
.hilo summary:focus-visible{outline:2px solid var(--acento);outline-offset:2px;border-radius:4px}
.hilo-lista{list-style:none;margin:6px 0 0;padding:8px 12px;background:var(--sup2);border-radius:10px;max-width:68ch}
.hilo-lista li{padding:5px 0;font-size:.92rem}
.hilo-lista li.principal{font-weight:600}
.hilo-lista .quien{color:var(--suave);font-weight:600}
.hilo-lista time{color:var(--suave);font-size:.8rem;font-variant-numeric:tabular-nums}
.hilo-lista .texto-hilo{overflow-wrap:anywhere}
.miniatura{display:block;max-width:220px;max-height:160px;margin:4px 0;border-radius:8px}
.descripcion{display:block;color:var(--suave);font-size:.85rem}
.agente{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin:0 0 20px;padding:0 0 16px;border-bottom:1px solid var(--borde)}
.agente h2{margin:0;padding:0;border:0;font-size:1rem}
.agente p{margin:2px 0 0;color:var(--suave);font-size:.9rem;max-width:52ch}
.agente-acciones{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.agente .copiar{min-height:44px;padding:0 20px;border:0;border-radius:999px;background:var(--acento);color:var(--sobre-acento);font:inherit;font-weight:650;cursor:pointer}
.agente .copiar:hover{background:var(--acento-hover)}
.agente .descargar{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;color:var(--acento);font-weight:650;text-decoration:none}
.agente .descargar:hover{background:var(--chip-bg)}
.agente [role=status]{flex-basis:100%;margin:0;min-height:0}
.acciones .boton-enlace{border-color:transparent;margin-left:-12px;padding:0 12px}
@media(max-width:520px){.agente .descargar{padding:0}}
.ninguna{margin:6px 0 4px;color:var(--suave)}
.columnas{display:grid;grid-template-columns:1fr;gap:0 40px}
.columna>h2{margin-top:24px}
ul.temas{list-style:none;margin:6px 0;padding:0}
ul.temas li{margin:0;padding:12px 0;border-bottom:1px solid var(--borde)}
ul.temas li:last-child{border-bottom:0}
ul.temas p{margin:2px 0 0;color:var(--suave)}
ul.temas p.origen{margin-top:6px;font-size:.9rem}
@media(min-width:800px){.columnas{grid-template-columns:1fr 1fr}.columna>h2{padding-top:16px}}
@media print{body{background:#fff;color:#000}.volver,.acciones{display:none}.contenido{border:0;padding:0}.pie{color:#444}}`;


// Copia el resumen en texto al portapapeles; si el navegador no deja, abre el texto para copiarlo a mano.
const JS_COPIAR = `(() => {
  const boton = document.querySelector('.agente .copiar');
  const estado = document.querySelector('.agente [role=status]');
  if (!boton) return;
  boton.addEventListener('click', async () => {
    estado.textContent = 'Copiando…';
    try {
      const r = await fetch(boton.dataset.url);
      if (!r.ok) throw new Error('estado ' + r.status);
      await navigator.clipboard.writeText(await r.text());
      estado.textContent = 'Texto copiado. Pégalo en tu agente; las imágenes van en el paquete .zip.';
    } catch (e) {
      estado.textContent = 'No se pudo copiar solo. Abre el texto y cópialo a mano:';
      const a = document.createElement('a');
      a.href = boton.dataset.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' abrir texto';
      estado.append(a);
    }
  });
})();`;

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
  const cuerpo = vacio
    ? `<div class="vacio"><p><strong>No hay mensajes guardados de este chat en ese periodo.</strong></p><p>${desdeVigilar}</p></div>`
    : resumen ? resumenAHtml(resumen, nombre || '', enlaceConversacion || '', conversacion || []) : markdownAHtml(markdown);
  const paquete = paqueteId && resumen && !vacio ? `<section class="agente" aria-labelledby="t-agente">
<div><h2 id="t-agente">Para tu agente de IA</h2><p>Todo el contexto de este periodo: el resumen con su evidencia, la conversación completa y las imágenes.</p></div>
<div class="agente-acciones"><button type="button" class="copiar" data-url="/reportes/${escaparHtml(paqueteId)}.md">Copiar texto</button><a class="descargar" href="/reportes/${escaparHtml(paqueteId)}.zip" download>Descargar paquete (.zip)</a></div>
<p role="status" aria-live="polite"></p>
</section>
<script>${JS_COPIAR}</script>
` : '';
  const acciones = enlaceConversacion
    ? `<p class="acciones"><a class="boton-enlace" href="${escaparHtml(enlaceConversacion)}">${ICONO_CHAT}Ver conversación</a></p>`
    : '';
  const pie = version ? `<footer class="pie">Resumen de WhatsApp v${escaparHtml(version)} · Desarrollado por JP</footer>` : '';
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
${acciones}
</header>
<main class="contenido${vacio ? ' sin-tarjeta' : ''}">
${paquete}${aviso ? `<p class="nota">${escaparHtml(aviso)}</p>` : ''}
${cuerpo}
</main>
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
