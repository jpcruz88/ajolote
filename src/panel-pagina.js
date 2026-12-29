// Páginas del panel. Modo "operar": entras, eliges un chat y pides su resumen o abres su conversación.
//   pagina()      la lista de todos los chats guardados, con buscador.
//   paginaChat()  un chat: periodo, "Generar resumen" y "Ver conversación".
// Sin dependencias: HTML + CSS + JS en línea. Los datos del servidor llegan solo por atributos ya
// escapados; el JS no inyecta HTML con datos ajenos.
import { escaparHtml } from './reporte.js';
import { TOKENS } from './estilos.js';
import { etiquetaRango, etiquetaReciente, diaLocal } from './fechas.js';
import { recurso } from './recursos.js';

const CSS = TOKENS + recurso('panel.css');

const JS_LISTA = recurso('panel-lista.js');

// Se puede iniciar más de una vez: al cambiar de chat en escritorio solo se reemplaza el detalle y se vuelve a llamar.
const JS_CHAT = recurso('panel-chat.js');
const JS_RESPONDER = recurso('panel-responder.js');
// En cada pantalla que cambia de chat sin recargar van juntos: el detalle nuevo puede traer la caja de respuesta.
const JS_PANTALLA_CHAT = `${JS_CHAT}</script>\n<script>${JS_RESPONDER}`;

const GLOBO = '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12h5"/>';
const svg = (interior) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${interior}</svg>`;
const FAVICON = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#008069"/><g transform="translate(4 4)" fill="none" stroke="#fff" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${GLOBO}</g></svg>`);
const ICONO_GRUPO = '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.8-5 5.5-5s5 2 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2c2.4.2 4.2 1.9 4.7 4.3"/>';
const ICONO_BUSCAR = svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const ICONO_FLECHA = svg('<path d="m9 6 6 6-6 6"/>').replace('<svg ', '<svg class="flecha" ');
const ICONO_AJUSTES = svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>');
const ICONO_ATRAS = svg('<path d="m15 6-6 6 6 6"/>');

function inicial(nombre) {
  const m = String(nombre ?? '').trim().match(/[\p{L}\p{N}]/u);
  return m ? m[0].toLocaleUpperCase('es') : '#';
}

function documento(titulo, cuerpo, scripts) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escaparHtml(titulo)}</title>
<link rel="icon" href="${FAVICON}">
<style>${CSS}</style>
</head>
<body>
${cuerpo}
${scripts}
</body>
</html>`;
}

const pie = (version) => `<footer class="pie">Ajolote v${escaparHtml(version)} · Desarrollado por JP</footer>`;

// Foto de perfil encima de la inicial (o del icono de grupo): si no hay foto, la inicial queda a la vista.
function avatar(c) {
  const foto = c.jid && !String(c.jid).startsWith('ig:')
    ? `<img class="foto-perfil" src="/avatar?chat=${encodeURIComponent(c.jid)}" alt="" loading="lazy" width="48" height="48">` : '';
  return `<span class="avatar" aria-hidden="true">${c.esGrupo ? svg(ICONO_GRUPO) : escaparHtml(inicial(c.nombre))}${foto}</span>`;
}

const plural = (n) => `${n} ${n === 1 ? 'mensaje' : 'mensajes'}`;

function fila(c, ahora, activo) {
  const nombre = escaparHtml(c.nombre);
  const href = escaparHtml(`/chat?chat=${encodeURIComponent(c.jid)}`);
  const buscar = escaparHtml(`${c.nombre} ${c.numero ?? ''}`);
  return `<li data-buscar="${buscar}" data-tipo="${c.esGrupo ? 'grupo' : 'persona'}"><a class="fila" href="${href}"${activo ? ' aria-current="page"' : ''}>
${avatar(c)}
<span class="datos"><span class="fila-alta"><span class="nombre">${nombre}</span><span class="hora">${escaparHtml(etiquetaReciente(c.ultimo, ahora))}</span></span><span class="detalle-fila">${escaparHtml(plural(c.total))}${c.borrador ? ' · <strong>Borrador</strong>' : ''}</span></span>
${ICONO_FLECHA}</a></li>`;
}

// Avance de la sincronización del historial. Lee /sincronizacion: cada 5 s mientras sincroniza, cada 30 s si no.
const JS_SYNC = recurso('panel-sync.js');

// Bloque de avance de la sincronización. Con `siempre` también muestra «terminada» (en Ajustes).
const bloqueSync = (siempre = false) => `<div id="sync" class="sync" role="status" aria-live="polite"${siempre ? ' data-siempre' : ''} hidden><p class="sync-titulo" id="sync-titulo"></p><progress id="sync-barra" max="100" hidden></progress><p class="suave" id="sync-detalle"></p></div>
<script>${JS_SYNC}</script>`;

const JS_USO = recurso('panel-uso.js');
const JS_IA = recurso('panel-ia.js');

// La columna izquierda: lo justo para llegar a un chat. Gasto, proveedores y claves viven en Ajustes.
function lateral(chats, version, aviso, ahora, activo, conSync = true) {
  const cuerpo = chats.length === 0
    ? `<div class="vacio"><p><strong>Todavía no hay mensajes guardados.</strong></p><p class="suave">Aparecen aquí en cuanto WhatsApp manda los primeros chats al servicio.</p></div>`
    : `<div class="lat-cuerpo"><label class="solo-lectores" for="buscar">Buscar entre ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'}</label>
<div class="busca">${ICONO_BUSCAR}<input type="search" id="buscar" placeholder="Buscar entre ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'}" autocomplete="off" enterkeyhint="search"></div>
<fieldset class="filtros"><legend class="solo-lectores">Tipo de chat</legend>
<div class="chips">
<input type="radio" name="filtro" value="todos" id="f-todos" checked><label class="chip" for="f-todos">Todos</label>
<input type="radio" name="filtro" value="personas" id="f-personas"><label class="chip" for="f-personas">Personas</label>
<input type="radio" name="filtro" value="grupos" id="f-grupos"><label class="chip" for="f-grupos">Grupos</label>
</div></fieldset>
<p class="suave" id="ayuda-busqueda" aria-live="polite"></p></div>
<div class="lat-lista"><ul class="filas" id="lista">
${chats.map((c) => fila(c, ahora, c.jid === activo)).join('\n')}
</ul>
<button type="button" class="boton secundario" id="mas" hidden>Mostrar más</button></div>`;
  return `<aside class="lateral" aria-label="Chats">
<div class="lat-cab"><span class="logo">${svg(GLOBO)}</span><p class="marca"><a href="/">Ajolote</a></p><a class="icono-lat" href="/ajustes" aria-label="Ajustes"${activo === 'ajustes' ? ' aria-current="page"' : ''}>${ICONO_AJUSTES}</a></div>
<p class="lat-preguntar"><a class="boton secundario" href="/preguntar"${activo === 'preguntar' ? ' aria-current="page"' : ''}>Preguntar</a><a class="boton secundario" href="/guardados"${activo === 'guardados' ? ' aria-current="page"' : ''}>Guardados</a></p>${chats.some((c) => c.borrador) ? `\n<p class="lat-borradores"><a href="/borradores"${activo === 'borradores' ? ' aria-current="page"' : ''}>Borradores (${chats.filter((c) => c.borrador).length})</a></p>` : ''}
<div class="aviso-global"><p id="aviso" class="msg error" role="alert"${aviso ? '' : ' hidden'}>${escaparHtml(aviso)}</p></div>
${conSync ? bloqueSync() : ''}
${cuerpo}
${pie(version)}
</aside>`;
}

// personas: [{ jid, nombre (el de WhatsApp), numero?, apodo }] para poner a cada una el nombre propio.
export function paginaNombres(chats, personas, version, ahora = new Date()) {
  const filas = personas.map((p) => {
    const quien = escaparHtml(p.apodo || p.nombre);
    const whatsapp = `WhatsApp: ${escaparHtml(p.nombre)}${p.numero ? ` · ${escaparHtml(p.numero)}` : ''}`;
    return `<li class="nombre-fila" data-buscar="${escaparHtml(`${p.nombre} ${p.apodo} ${p.numero}`.toLowerCase())}">
<div class="nombre-info"><strong data-original="${escaparHtml(p.nombre)}">${quien}</strong><span class="suave">${whatsapp}</span></div>
<form class="nombre-form"><input type="text" maxlength="60" value="${escaparHtml(p.apodo)}" placeholder="Tu nombre" data-jid="${escaparHtml(p.jid)}" aria-label="Tu nombre para ${quien}"><button type="submit" class="boton secundario">Guardar</button><span role="status"></span></form>
</li>`;
  }).join('\n');
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'ajustes', false)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/ajustes" aria-label="Ajustes">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Nombres</h1><p class="suave">WhatsApp solo da el nombre de perfil. Escribe aquí cómo los tienes tú.</p></div></header>
<div class="ajustes">
<div class="nombres-barra"><input type="search" id="nombres-buscar" placeholder="Buscar por nombre o número" aria-label="Buscar persona"><label class="incluir"><input type="checkbox" id="nombres-pendientes"> Solo sin nombre mío</label></div>
<ul class="nombres-lista" id="nombres-lista">
${filas}
</ul>
</div>
${pie(version)}
</main>
</div>`;
  return documento('Nombres', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_NOMBRES}</script>`);
}

export function paginaOcultos(chats, quitados, version, ahora = new Date()) {
  const fila = (q) => `<li class="nombre-fila"><div class="nombre-info"><strong>${escaparHtml(q.nombre)}</strong><span class="suave">${q.estado === 'oculto' ? 'Oculto: se sigue guardando' : 'Eliminado: no se guarda nada'}</span></div>
<p class="quitar-botones"><button type="button" class="boton secundario" data-fuera="volver" data-estado="${escaparHtml(q.estado)}" data-chat="${escaparHtml(q.chat)}">${q.estado === 'oculto' ? 'Volver a mostrar' : 'Volver a permitir'}</button><span role="status"></span></p></li>`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'ajustes', false)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/ajustes" aria-label="Ajustes">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Ocultos y eliminados</h1><p class="suave">Lo eliminado empieza de cero si lo vuelves a permitir.</p></div></header>
<div class="ajustes">
${quitados.length ? `<ul class="nombres-lista">${quitados.map(fila).join('\n')}</ul>` : '<p class="suave">No has ocultado ni eliminado ningún chat.</p>'}
</div>
${pie(version)}
</main>
</div>`;
  return documento('Ocultos y eliminados', cuerpo, `<script>${JS_LISTA}</script>`);
}

export function paginaAjustes(chats, version, conVideo, ahora = new Date()) {
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'ajustes', false)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Ajustes</h1><p class="suave">Sincronización, gasto de IA y claves.</p></div></header>
<div class="ajustes">
<section aria-labelledby="h-sync"><h2 id="h-sync">Sincronización</h2>${bloqueSync(true)}</section>
<section aria-labelledby="h-gasto"><h2 id="h-gasto">Gasto de IA</h2><div id="uso" class="uso" role="status" data-abierto hidden></div></section>
<section aria-labelledby="h-ia"><h2 id="h-ia">Proveedores de IA</h2><p class="suave">Se usa el primero; si no tiene saldo o no responde, pasa al siguiente. Con clave de OpenRouter, también describe imágenes si Gemini no puede.</p><div id="ia" class="uso" data-abierto hidden></div></section>
<section aria-labelledby="h-nombres"><h2 id="h-nombres">Nombres</h2><p class="suave">Pon a cada contacto el nombre con el que lo tienes en tu teléfono.</p><a class="boton secundario" href="/nombres">Poner nombres a mis contactos</a></section>
<section aria-labelledby="h-fuera"><h2 id="h-fuera">Chats ocultos y eliminados</h2><a class="boton secundario" href="/ocultos">Ver ocultos y eliminados</a></section>
${conVideo ? '<section aria-labelledby="h-herr"><h2 id="h-herr">Herramientas</h2><a class="boton secundario" href="/video">Resumir un video de Instagram</a></section>' : ''}
</div>
${pie(version)}
</main>
</div>`;
  return documento('Ajustes', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_USO}</script>\n<script>${JS_IA}</script>`);
}

const JS_VIDEO = recurso('panel-video.js');
const JS_PREGUNTAR = recurso('panel-preguntar.js');
const JS_NOMBRES = recurso('panel-nombres.js');
const JS_GUARDADOS = recurso('panel-guardados.js');

const TIPOS_GUARDADO = { repo: 'Repo', noticia: 'Noticia', video: 'Video', otro: 'Enlace' };
const enlaceWeb = (url, texto) => (/^https?:\/\//.test(url) ? `<a href="${escaparHtml(url)}" target="_blank" rel="noopener noreferrer">${texto}</a>` : escaparHtml(url));
const comando = (c) => `<div class="g-comando"><code>${escaparHtml(c)}</code><button type="button" class="boton secundario" data-copiar="${escaparHtml(c)}">Copiar</button></div>`;
const boton = (accion, texto) => `<button type="button" class="boton secundario" data-accion="${accion}">${texto}</button>`;

function tarjeta(i, ahora) {
  const f = i.estado === 'listo' ? i.ficha : null;
  const estado = { pendiente: 'En espera', error: 'No se pudo abrir', 'sin-abrir': 'Sin abrir' }[i.estado];
  const meta = [f ? TIPOS_GUARDADO[f.tipo] : estado, etiquetaReciente(i.enviado, ahora), f?.sinVideo ? 'sin ver el video' : ''].filter(Boolean).join(' · ');
  const comandos = f ? [...f.repos.map((r) => r.clonar), ...f.comandos] : [];
  const buscar = [f?.titulo, f?.queEs, f?.paraQue, i.url, i.nota].filter(Boolean).join(' ');
  const partes = [
    `<p class="g-meta">${escaparHtml(meta)}</p>`,
    `<h2>${escaparHtml(f ? f.titulo : i.url)}</h2>`,
    f ? `<p>${escaparHtml(f.queEs)}</p>${f.paraQue ? `<p><strong>Para qué:</strong> ${escaparHtml(f.paraQue)}</p>` : ''}` : '',
    i.estado === 'error' ? `<p class="suave">${escaparHtml(i.motivo ?? '')}</p>` : '',
    i.estado === 'sin-abrir' ? '<p class="suave">Parece un documento o un enlace con acceso: no se abre solo.</p>' : '',
    i.nota ? `<p class="suave">Tu nota: ${escaparHtml(i.nota)}</p>` : '',
    comandos.length ? `${comandos.map(comando).join('')}<p class="suave">Copiados de la fuente. Revísalos antes de ejecutarlos.</p>` : '',
    f?.repos.length ? `<p class="suave">Repositorios: ${f.repos.map((r) => enlaceWeb(r.url, escaparHtml(r.url.replace('https://github.com/', '')))).join(' · ')}</p>` : '',
    `<p class="g-acciones">${enlaceWeb(i.url, 'Abrir')}${f ? boton(i.visto ? 'no-visto' : 'visto', i.visto ? 'Visto ✓' : 'Ya lo vi') : ''}${i.estado === 'error' ? boton('reintentar', 'Reintentar') : ''}${i.estado === 'sin-abrir' ? boton('abrir', 'Abrir y hacer ficha') : ''}<span role="status"></span></p>`,
  ];
  return `<li class="g-tarjeta${i.visto ? ' visto' : ''}" id="g-${escaparHtml(i.id)}" data-id="${escaparHtml(i.id)}" data-tipo="${f ? f.tipo : ''}" data-buscar="${escaparHtml(buscar.toLowerCase())}">
${partes.filter(Boolean).join('\n')}
</li>`;
}

export function paginaGuardados(chats, items, pendientes, version, ahora = new Date(), aviso = '') {
  const chip = (valor, texto, activo = false) => `<input type="radio" name="g-tipo" value="${valor}" id="g-t-${valor || 'todos'}"${activo ? ' checked' : ''}><label class="chip" for="g-t-${valor || 'todos'}">${texto}</label>`;
  const contenido = items.length === 0
    ? '<p class="suave">Todavía no hay nada. Mándate un enlace por WhatsApp y aparecerá aquí.</p>'
    : `<div class="g-barra"><input type="search" id="g-buscar" placeholder="Buscar" aria-label="Buscar en guardados">
<fieldset class="filtros"><legend class="solo-lectores">Tipo</legend><div class="chips">${chip('', 'Todos', true)}${chip('repo', 'Repos')}${chip('noticia', 'Noticias')}${chip('video', 'Videos')}</div></fieldset>
<label class="incluir"><input type="checkbox" id="g-sin-ver"> Solo sin ver</label></div>
<p class="suave" id="g-vacio" hidden>Nada coincide.</p>
<ul class="g-lista">
${items.map((i) => tarjeta(i, ahora)).join('\n')}
</ul>`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, aviso, ahora, 'guardados', false)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Guardados</h1><p class="suave">${pendientes ? `Faltan ${pendientes} por revisar. Se procesan hasta 40 al día.` : 'Los enlaces que te mandas, explicados.'}</p></div></header>
<div class="guardados">
${aviso ? `<p class="msg error">${escaparHtml(aviso)}</p>` : ''}
${contenido}
</div>
${pie(version)}
</main>
</div>`;
  return documento('Guardados', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_GUARDADOS}</script>`);
}

export function paginaPreguntar(chats, marcados, version, ahora = new Date()) {
  const alcance = marcados === 0 ? 'Todavía no marcas ningún chat: abre uno y activa «Incluir en Preguntar».' : `Busca en ${marcados === 1 ? 'el chat que marcaste' : `los ${marcados} chats que marcaste`}: primero en sus resúmenes y luego en los mensajes.`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'preguntar')}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Preguntar</h1><p class="suave">${alcance}</p></div>
<div class="pre-acciones"><button type="button" class="boton secundario" id="nueva-conversacion">Nueva</button>
<details class="anteriores"><summary class="boton secundario">Anteriores</summary><ul id="anteriores-lista"></ul></details></div></header>
<ol id="charla" aria-live="polite"></ol>
<form id="form-preguntar" aria-label="Hacer una pregunta">
<label class="solo-lectores" for="pregunta">Tu pregunta</label>
<input type="text" id="pregunta" autocomplete="off" enterkeyhint="send" maxlength="1000" placeholder="¿En cuánto quedó la cotización?" required>
<button type="submit" class="boton primario">Preguntar</button>
</form>
</main>
</div>`;
  return documento('Preguntar', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_PREGUNTAR}</script>`);
}

export function paginaVideo(chats, version, ahora = new Date()) {
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'video')}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Resumir un video de Instagram</h1><p class="suave">Pega el enlace de un reel o video. Se baja, se resume con Gemini y no se guarda.</p></div></header>
<form id="form-video" novalidate aria-label="Resumir un video de Instagram">
<label for="url-video">Enlace del video</label>
<input type="url" id="url-video" name="url" placeholder="https://www.instagram.com/reel/…" autocomplete="off" inputmode="url" required>
<button type="submit" class="boton">Resumir video</button>
</form>
<div id="estado-video" aria-live="polite"></div>
${pie(version)}
</main>
</div>`;
  return documento('Resumir un video', cuerpo, `<script>${JS_VIDEO}</script>`);
}

// chats: [{ jid, nombre, numero?, esGrupo, total, ultimo }] ya ordenados, el más reciente primero.
export function pagina(chats, version, aviso = '', ahora = new Date()) {
  const cuerpo = `<div class="app">
${lateral(chats, version, aviso, ahora, null)}
<main class="detalle detalle-vacio solo-escritorio"><div><span class="vacio-logo">${svg(GLOBO)}</span><h2>Elige un chat</h2><p>Su resumen o su conversación aparecen aquí.</p></div></main>
</div>`;
  return documento('Ajolote', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_PANTALLA_CHAT}</script>`);
}

// La caja para contestar; con borrador del agente se abre ya llena.
const formResponder = (jid, b) => `<form class="form-responder" method="post" data-chat="${escaparHtml(jid)}"${b ? ` data-borrador="${escaparHtml(b.id)}"` : ''}>
<label class="solo-lectores" for="r-${escaparHtml(b?.id ?? 'nuevo')}">Mensaje</label>
<textarea id="r-${escaparHtml(b?.id ?? 'nuevo')}" name="texto" rows="3" maxlength="4000" required placeholder="Escribe tu respuesta">${b ? escaparHtml(b.texto) : ''}</textarea>
<p class="responder-botones"><button type="submit" class="boton ${b ? 'primario' : 'secundario'}">Enviar</button>${b ? `<button type="button" class="boton secundario" data-descartar="${escaparHtml(b.id)}">Descartar</button>` : ''}<span role="status"></span></p></form>`;

export function paginaBorradores(chats, items, version, ahora = new Date()) {
  const tarjeta = (b) => `<li class="borrador"><h2><a href="/chat?chat=${encodeURIComponent(b.chat)}">${escaparHtml(b.nombre)}</a></h2>
<ul class="borrador-contexto">${b.recientes.map((m) => `<li><strong>${escaparHtml(m.quien)}:</strong> ${escaparHtml(m.texto)}</li>`).join('')}</ul>
${b.motivo ? `<p class="suave">${escaparHtml(b.motivo)}</p>` : ''}
${b.citado ? `<p class="suave">Responde a ${escaparHtml(b.citado.quien)}: «${escaparHtml(b.citado.texto)}»</p>` : ''}
${formResponder(b.chat, b)}</li>`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'borradores', false)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
<div class="det-cab"><h1>Borradores</h1><p class="suave">Un borrador sale solo cuando tú lo envías.</p></div></header>
<div class="ajustes">
${items.length ? `<ul class="borradores">${items.map(tarjeta).join('\n')}</ul>` : '<p class="suave">No hay borradores pendientes. Pídele a tu agente que revise los chats visibles.</p>'}
</div>
${pie(version)}
</main>
</div>`;
  return documento('Borradores', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_RESPONDER}</script>`);
}

// c: { jid, nombre, esGrupo, total, primero, ultimo, hoy }  hoy: ¿hay mensajes de hoy?
// chats: la misma lista de la pantalla inicial, para mostrarla a la izquierda.
// Chat unido solo por el nombre: se enseña lo que se unió para que el usuario decida si es la misma persona.
const porConfirmar = (c) => `<div class="responder por-confirmar">
<p class="suave">Este chat se unió solo por el nombre. Para responder o mostrarlo al agente, confirma que estos mensajes son de la misma persona:</p>
<ul>${c.responde.muestra.map((m) => `<li><strong>${m.propio ? 'Tú' : escaparHtml(m.nombre || 'Sin nombre')}</strong> · ${escaparHtml(diaLocal(m.fecha))}: ${escaparHtml((m.texto || `[${m.tipo}]`).slice(0, 140))}</li>`).join('')}</ul>
<p class="quitar-botones"><button type="button" class="boton secundario" data-confirmar="${escaparHtml(c.jid)}">Es la misma persona</button><span role="status"></span></p>
</div>`;

export function paginaChat(c, version, ahora = new Date(), chats = [], aviso = '') {
  const nombre = escaparHtml(c.nombre);
  const meta = `${plural(c.total)}, ${escaparHtml(etiquetaRango(c.primero, c.ultimo))}`;
  const dia = diaLocal(c.ultimo);
  const r = c.recordado;
  const marcado = (v) => ((r?.periodo ?? 'hoy') === v ? ' checked' : '');
  const fechas = r ? { desde: ` value="${escaparHtml(r.desde)}"`, hasta: ` value="${escaparHtml(r.hasta)}"` } : { desde: '', hasta: '' };
  const guardados = c.resumenes?.length ? `<section class="resumenes" aria-labelledby="h-resumenes"><h2 id="h-resumenes">Resúmenes guardados</h2><ul>
${c.resumenes.map((x) => `<li><a href="/reportes/${escaparHtml(x.id)}" data-reporte><strong>${escaparHtml(etiquetaRango(x.desde, x.hasta))}</strong><span class="suave">${escaparHtml(`${plural(x.mensajes)} · ${etiquetaReciente(x.creado, ahora)}${x.nuevos ? ` · +${x.nuevos} ${x.nuevos === 1 ? 'nuevo' : 'nuevos'}` : ''}`)}</span></a></li>`).join('\n')}
</ul></section>` : '';
  const sugerencia = r ? (r.periodo === 'rango' ? `<p class="ultimo">Tu último periodo: ${escaparHtml(etiquetaRango(`${r.desde}T12:00:00.000Z`, `${r.hasta}T12:00:00.000Z`))}.</p>` : '') : c.hoy ? '' : `<p class="ultimo">Hoy no hay mensajes. El último fue ${escaparHtml(etiquetaReciente(c.ultimo, ahora))}. <button type="button" class="enlace" data-dia="${escaparHtml(dia)}">Usar ese día</button></p>`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, aviso, ahora, c.jid)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
${avatar(c)}
<div class="det-cab"><h1>${nombre}</h1><p class="suave">${meta}</p></div>${c.renombrable ? `<button type="button" class="renombrar-chat" data-jid="${escaparHtml(c.jid)}" data-nombre="${nombre}">Renombrar</button>` : ''}${c.incluido === undefined ? '' : `<label class="incluir"><input type="checkbox" data-incluir="${escaparHtml(c.jid)}"${c.incluido ? ' checked' : ''}> Incluir en Preguntar</label>`}${c.responde && !c.responde.sinConfirmar ? `<label class="incluir agente"><input type="checkbox" data-agente="${escaparHtml(c.jid)}"${c.responde.agente ? ' checked' : ''}> Visible para el agente</label>` : ''}</header>
<details class="quitar"><summary>Ocultar o eliminar</summary>
<p class="suave">Ocultar: sale de la lista y de «Preguntar»; lo recuperas en Ajustes. Eliminar: borra de Ajolote sus mensajes, fotos, audios y resúmenes, y no se guardan los nuevos. Lo borrado no se recupera. Tu WhatsApp no cambia.</p>
<p class="quitar-botones"><button type="button" class="boton secundario" data-fuera="ocultar" data-chat="${escaparHtml(c.jid)}">Ocultar</button><button type="button" class="boton secundario peligro" data-fuera="eliminar" data-chat="${escaparHtml(c.jid)}">Eliminar para siempre</button><span role="status"></span></p></details>
<form id="form-resumen" data-chat="${escaparHtml(c.jid)}" data-nombre="${nombre}" novalidate aria-label="Pedir un resumen">
<div class="barra-form">
<fieldset><legend class="solo-lectores">Periodo</legend>
<div class="chips">
<input type="radio" name="periodo" value="hoy" id="p-hoy"${marcado('hoy')}><label class="chip" for="p-hoy">Hoy</label>
<input type="radio" name="periodo" value="ayer" id="p-ayer"${marcado('ayer')}><label class="chip" for="p-ayer">Ayer</label>
<input type="radio" name="periodo" value="7dias" id="p-7dias"${marcado('7dias')}><label class="chip" for="p-7dias">7 días</label>
<input type="radio" name="periodo" value="rango" id="p-rango"${marcado('rango')}><label class="chip" for="p-rango">Rango</label>
</div></fieldset>
<div class="acciones-form">
<button type="submit" class="boton primario" id="generar">Generar resumen</button>
<button type="button" class="boton secundario" id="ver-conversacion">Ver conversación</button>
</div>
</div>
${sugerencia}
<div id="rango" hidden>
<div class="campo"><label for="desde">Desde</label><input type="date" id="desde" name="desde"${fechas.desde}></div>
<div class="campo"><label for="hasta">Hasta</label><input type="date" id="hasta" name="hasta"${fechas.hasta}></div>
</div>
</form>
${c.responde?.sinConfirmar ? porConfirmar(c) : ''}
${c.responde && !c.responde.sinConfirmar ? `<details class="responder"${c.responde.borrador ? ' open' : ''}><summary>Responder</summary>
${c.responde.borrador ? `<p class="suave">Borrador del agente${c.responde.borrador.motivo ? `: ${escaparHtml(c.responde.borrador.motivo)}` : ''}</p>` : ''}
${formResponder(c.jid, c.responde.borrador)}</details>` : ''}
${guardados}
<div class="resultado">
<div id="estado" aria-live="polite"></div>
<p id="vista-ayuda">Elige el periodo y pide el resumen, o abre la conversación. Aparecerá aquí.</p>
<div id="vista" hidden><iframe id="marco" title="Resumen o conversación"></iframe></div>
</div>
</main>
</div>`;
  return documento(c.nombre, cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_PANTALLA_CHAT}</script>`);
}
