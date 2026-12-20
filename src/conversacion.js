// Página de conversación: los mensajes de un chat vigilado en un periodo, como se leen en el chat,
// con las imágenes a la vista y los audios con reproductor. No usa Gemini: lee del almacén local.
// Todo texto que viene de WhatsApp se escapa antes de llegar al HTML.
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { escaparHtml, ID_REPORTE } from './reporte.js';
import { inicioDelDia, finDelDia, etiquetaPeriodo, etiquetaRango, etiquetaDia } from './fechas.js';
import { BASE_CSS, DETECTAR_MARCO, FLECHA, ICONO_BUSCAR, ICONO_CHAT, ICONO_IMAGEN, ICONO_AUDIO } from './estilos.js';
import { conNombres } from './nombres.js';
import { recurso } from './recursos.js';

export const POR_PAGINA = 300;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ID_MEDIO = /^[A-Za-z0-9_-]{1,100}$/;

const CSS = recurso('conversacion.css');

// Filtro local, sin red: por texto (incluye las transcripciones) y por tipo de mensaje.
const JS = recurso('conversacion.js');

// Si se llegó desde un reporte que no puso su id en la dirección (los generados antes de este cambio),
// se recupera del referente: solo del mismo sitio y solo si la ruta es /reportes/<id>.
const JS_REFERENTE = recurso('conversacion-referente.js');


// Iconos de la barra: abren su panel (buscar / ir a otro día); solo uno abierto a la vez.
const JS_BARRA = recurso('conversacion-barra.js');

const ICONO_CALENDARIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>';

const dos = (n) => String(n).padStart(2, '0');
const hora = (iso) => { const d = new Date(iso); return `${dos(d.getHours())}:${dos(d.getMinutes())}`; };
const diaClave = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`; };
const tono = (nombre) => [...String(nombre ?? '')].reduce((s, c) => s + c.charCodeAt(0), 0) % 5;

// Texto del mensaje: escapado primero; solo los enlaces http(s) se vuelven clicables.
function conEnlaces(texto) {
  return escaparHtml(texto).replace(/https?:\/\/[^\s<]+/g, (url) => {
    const cola = /[.,;:!?)]+$/.exec(url)?.[0] ?? '';
    const limpia = cola ? url.slice(0, -cola.length) : url;
    return `<a href="${limpia}" target="_blank" rel="noopener noreferrer">${limpia}</a>${cola}`;
  });
}

// Aviso de un archivo que no se puede mostrar: qué es y por qué.
function sinMedio(m, icono, que) {
  if (m.recuperable) {
    const [titulo, boton] = que === 'Imagen' ? ['Imagen no guardada', 'Cargar imagen'] : ['Audio no guardado', 'Cargar audio'];
    return `<div class="sin-medio recuperable">${icono}<p><strong>${titulo}</strong><span>Se puede pedir a WhatsApp.</span></p><button type="button" class="cargar boton secundario">${boton}</button></div>`;
  }
  const titulo = que === 'Imagen' ? 'Imagen no guardada' : 'Audio no guardado';
  const motivo = m.sinMedio ? 'No se puede pedir de nuevo a WhatsApp.' : 'No se guardó el archivo de este mensaje.';
  return `<div class="sin-medio">${icono}<p><strong>${titulo}</strong><span>${motivo}</span></p></div>`;
}

function cuerpoMedio(m) {
  const nombre = escaparHtml(m.nombre || 'un contacto');
  const parrafo = m.texto ? `<p class="texto">${conEnlaces(m.texto)}</p>` : '';
  if (m.tipo === 'imagen') {
    if (m.urlMedio) {
      const u = escaparHtml(m.urlMedio);
      return `<a class="foto" href="${u}" target="_blank" rel="noopener">\n<img src="${u}" alt="Imagen enviada por ${nombre}" loading="lazy">\n</a>${parrafo}`;
    }
    return `${sinMedio(m, ICONO_IMAGEN, 'Imagen')}${parrafo}`;
  }
  if (m.urlMedio) {
    const u = escaparHtml(m.urlMedio);
    const transcripcion = m.transcripcion
      ? `<p class="transcripcion"><strong>Transcripción</strong> ${escaparHtml(m.transcripcion)}</p>`
      : '<p class="transcripcion"><button type="button" class="transcribir boton secundario">Transcribir</button></p>';
    return `<audio controls preload="none">\n<source src="${u}" type="audio/ogg">\n<source src="${u}.m4a" type="audio/mp4">\n</audio>${transcripcion}`;
  }
  return sinMedio(m, ICONO_AUDIO, 'Audio');
}

function mensajeHtml(m, destacado = '') {
  const propio = m.propio === true;
  const autor = m.esGrupo && !propio
    ? `<span class="autor t${tono(m.nombre)}">${escaparHtml(m.nombre || 'Alguien del grupo')}</span>`
    : '';
  const cuerpo = m.tipo === 'imagen' || m.tipo === 'audio'
    ? cuerpoMedio(m)
    : `<p class="texto">${conEnlaces(m.texto ?? '')}</p>`;
  const tipo = m.tipo === 'imagen' || m.tipo === 'audio' ? m.tipo : 'texto';
  const marca = destacado && m.id === destacado ? ` destacado" id="m-${escaparHtml(m.id)}` : '';
  return `<li class="msg ${propio ? 'propio' : 'ajeno'}${marca}" data-tipo="${tipo}" data-msg="${escaparHtml(m.id ?? '')}">\n${autor}${cuerpo}\n<time datetime="${escaparHtml(m.fecha)}">${hora(m.fecha)}</time>\n</li>`;
}

function navegacion({ chat, desde, hasta, reporte, pagina, totalPaginas }) {
  if (totalPaginas <= 1) return '';
  const enlace = (n, texto) => {
    const q = new URLSearchParams({ chat, desde, hasta, ...(reporte ? { reporte } : {}), pagina: String(n) });
    return `<a class="pagina-enlace" rel="${texto === 'Anterior' ? 'prev' : 'next'}" href="${escaparHtml(`/conversacion?${q}`)}">${texto}</a>`;
  };
  return `<nav class="paginas" aria-label="Páginas de la conversación">
${pagina > 1 ? enlace(pagina - 1, 'Anterior') : '<span></span>'}
<span>Página ${pagina} de ${totalPaginas}</span>
${pagina < totalPaginas ? enlace(pagina + 1, 'Siguiente') : '<span></span>'}
</nav>`;
}

export function renderConversacion({ nombre, chat, desde, hasta, reporte, mensajes, total, pagina, totalPaginas, version, guardados, destacado }) {
  const titulo = escaparHtml(nombre || chat || 'Conversación');
  const cuenta = `${total} ${total === 1 ? 'mensaje' : 'mensajes'}`;
  let diaActual = null;
  const filas = [];
  for (const m of mensajes) {
    const clave = diaClave(m.fecha);
    if (clave !== diaActual) {
      diaActual = clave;
      filas.push(`<li class="dia">${escaparHtml(etiquetaDia(m.fecha))}</li>`);
    }
    filas.push(mensajeHtml(m, destacado));
  }
  const nav = navegacion({ chat, desde, hasta, reporte, pagina, totalPaginas });
  const acciones = reporte
    ? `<p class="acciones"><a class="boton-enlace" href="/reportes/${escaparHtml(reporte)}">${ICONO_CHAT}Ver resumen</a></p>`
    : '';
  const cuerpo = mensajes.length === 0
    ? `<div class="vacio"><p><strong>No hay mensajes guardados de este chat en ese periodo.</strong></p><p>${guardados ? `Este chat tiene mensajes guardados ${escaparHtml(etiquetaRango(guardados.primero, guardados.ultimo))}. Prueba con otro día.` : 'Todavía no hay ningún mensaje guardado de este chat.'}</p></div>`
    : `${nav}<ol class="mensajes" id="lista" data-chat="${escaparHtml(chat)}">\n${filas.join('\n')}\n</ol>\n${nav}`;
  const buscador = mensajes.length === 0 ? '' : `<div class="panel-herr" id="panel-buscar" hidden>
<div class="busca">${ICONO_BUSCAR}<input type="search" id="buscar" placeholder="Buscar en esta página…" aria-label="Buscar en los mensajes" autocomplete="off" spellcheck="false"></div>
</div>`;
  const filtros = mensajes.length === 0 ? '' : `<fieldset class="chips"><legend class="solo-lectores">Mostrar</legend>
<input type="radio" name="tipo" value="todo" id="t-todo" checked><label class="chip" for="t-todo">Todo</label>
<input type="radio" name="tipo" value="imagen" id="t-imagen"><label class="chip" for="t-imagen">Imágenes</label>
<input type="radio" name="tipo" value="audio" id="t-audio"><label class="chip" for="t-audio">Audios</label>
</fieldset>
<p id="resultado" aria-live="polite"></p>`;
  const irDia = guardados ? `<div class="panel-herr" id="panel-dia" hidden>
<form id="ir-dia" method="get" action="/conversacion" class="ir-dia">
<input type="hidden" name="chat" value="${escaparHtml(chat)}">${reporte ? `<input type="hidden" name="reporte" value="${escaparHtml(reporte)}">` : ''}
<label for="dia">Ir a otro día</label>
<input type="date" name="dia" id="dia" required min="${escaparHtml(diaClave(guardados.primero))}" max="${escaparHtml(diaClave(guardados.ultimo))}">
<button type="submit" class="boton primario">Ir</button>
</form>
</div>` : '';
  const iconos = `${mensajes.length === 0 ? '' : `<button type="button" class="icono" data-abre="panel-buscar" aria-label="Buscar en esta página" aria-expanded="false" aria-controls="panel-buscar">${ICONO_BUSCAR}</button>`}${guardados ? `<button type="button" class="icono" data-abre="panel-dia" aria-label="Ir a otro día" aria-expanded="false" aria-controls="panel-dia">${ICONO_CALENDARIO}</button>` : ''}`;
  const pie = version ? `<footer class="pie">Resumen de WhatsApp v${escaparHtml(version)} · Desarrollado por JP</footer>` : '';
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${titulo}</title>
<style>${BASE_CSS}${CSS}</style>
${DETECTAR_MARCO}
</head>
<body>
<div class="pagina">
<div class="barra-sup">
<a class="volver" href="/" aria-label="Volver al panel">${FLECHA}<span class="txt">Volver al panel</span></a>
${iconos}
${acciones}
</div>
<header class="cabecera">
<h1>${titulo}</h1>
<p class="meta">${escaparHtml(etiquetaPeriodo(desde, hasta))} <span class="nw">· ${cuenta}</span></p>
</header>
${buscador}
${irDia}
${filtros}
<main>
${cuerpo}
</main>
${pie}
</div>
${mensajes.length === 0 ? '' : `<script>${JS}</script>`}
<script>${JS_BARRA}</script>
<script>${JS_REFERENTE}</script>
</body>
</html>
`;
}

function paginaError(estado, titulo, detalle) {
  return {
    estado,
    html: `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${escaparHtml(titulo)}</title><style>${BASE_CSS}</style></head>
<body><div class="pagina"><a class="volver" href="/">${FLECHA}Volver al panel</a><h1>${escaparHtml(titulo)}</h1><p>${escaparHtml(detalle)}</p></div></body></html>
`,
  };
}

function limite(valor, esFin) {
  if (FECHA.test(valor)) return esFin ? finDelDia(valor) : inicioDelDia(valor);
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
};

// GET /conversacion?chat=<jid>&desde=<AAAA-MM-DD|ISO>&hasta=<...>&pagina=<n>
export function crearConversacion({ almacen, vigilados, nombrePara, nombres, version, dirReportes }) {
  return async function conversacion({ ruta }) {
    const q = new URL(String(ruta), 'http://local').searchParams;
    const chat = q.get('chat');
    if (!chat) return paginaError(400, 'Falta el chat', 'Abre la conversación desde el panel.');
    // Primero el rechazo: antes de leer un solo mensaje.
    if (!(await vigilados.esVigilado(chat))) return paginaError(403, 'Chat no vigilado', 'Solo se pueden ver los chats que vigilas.');
    // "Ir a otro día" manda un solo día; si no, el periodo del panel o de un reporte.
    const dia = q.get('dia');
    const desde = limite(dia ?? q.get('desde') ?? hoy(), false);
    const hasta = limite(dia ?? q.get('hasta') ?? hoy(), true);
    if (!desde || !hasta || desde > hasta) return paginaError(400, 'Fechas no válidas', 'Revisa el periodo e inténtalo de nuevo.');

    // Reporte de origen: solo si el id es válido y el archivo existe, para no mostrar un enlace roto.
    const idReporte = q.get('reporte');
    const reporte = dirReportes && idReporte && ID_REPORTE.test(idReporte)
      && (await access(join(dirReportes, `${idReporte}.html`)).then(() => true, () => false))
      ? idReporte : null;

    const delChat = await almacen.leer({ chat });
    const guardados = delChat.length > 0 ? { primero: delChat[0].fecha, ultimo: delChat[delChat.length - 1].fecha } : null;
    const d0 = Date.parse(desde);
    const h0 = Date.parse(hasta);
    const todos = delChat.filter((m) => { const t = Date.parse(m.fecha); return t >= d0 && t <= h0; });
    const totalPaginas = Math.max(1, Math.ceil(todos.length / POR_PAGINA));
    // msg=<id>: ir al mensaje que enlaza el resumen. Solo cuenta si existe en este periodo.
    const pedido = q.get('msg');
    const posicion = pedido && pedido.length <= 200 ? todos.findIndex((m) => m.id === pedido) : -1;
    const destacado = posicion >= 0 ? pedido : '';
    let pagina = Number.parseInt(q.get('pagina') ?? (posicion >= 0 ? String(Math.floor(posicion / POR_PAGINA) + 1) : '1'), 10);
    if (!Number.isInteger(pagina) || pagina < 1) pagina = 1;
    pagina = Math.min(pagina, totalPaginas);
    // Nombres reales en lugar de números internos; si Evolution no responde se muestra un rastro corto.
    const mapaNombres = await Promise.resolve(nombres?.()).catch(() => undefined);
    const mensajes = conNombres(todos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA), mapaNombres);

    for (const m of mensajes) {
      if ((m.tipo !== 'audio' && m.tipo !== 'imagen') || !ID_MEDIO.test(String(m.mediaId ?? ''))) continue;
      if (!(await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype }))) {
        m.recuperable = Boolean(m.medio); // hay datos para pedirlo a WhatsApp
        continue;
      }
      m.urlMedio = `/medios/${encodeURIComponent(m.mediaId)}`;
      if (m.tipo === 'audio') m.transcripcion = await almacen.leerTranscripcion({ mediaId: m.mediaId, mimetype: m.mimetype });
    }
    const nombre = await Promise.resolve(nombrePara?.(chat)).catch(() => undefined) || mapaNombres?.get(chat);
    return {
      estado: 200,
      html: renderConversacion({ nombre, chat, desde, hasta, reporte, mensajes, total: todos.length, pagina, totalPaginas, version, guardados, destacado }),
    };
  };
}
