// Páginas del panel. Modo "operar": entras, eliges un chat y pides su resumen o abres su conversación.
//   pagina()      la lista de todos los chats guardados, con buscador.
//   paginaChat()  un chat: periodo, "Generar resumen" y "Ver conversación".
// Sin dependencias: HTML + CSS + JS en línea. Los datos del servidor llegan solo por atributos ya
// escapados; el JS no inyecta HTML con datos ajenos.
import { escaparHtml } from './reporte.js';
import { TOKENS } from './estilos.js';
import { etiquetaRango, etiquetaReciente, diaLocal } from './fechas.js';

const CSS = String.raw`${TOKENS}
* { box-sizing: border-box; }
html { scrollbar-color: var(--borde) transparent; -webkit-text-size-adjust: 100%; }
body {
  margin: 0; background: var(--bg); color: var(--texto);
  font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  accent-color: var(--acento);
}
::selection { background: var(--chip-bg); color: var(--texto); }
input, select, button { font: inherit; color: inherit; caret-color: var(--acento); }
:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
[hidden] { display: none !important; }
.solo-lectores { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Aplicación: lista de chats a la izquierda, chat a la derecha (en móvil, una pantalla a la vez). */
.app { min-height: 100dvh; }
.lateral { background: var(--lateral); padding: 0 0 24px; }
.lat-cab { display: flex; align-items: center; gap: 12px; padding: 14px 16px 10px; }
.logo { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--acento); color: var(--sobre-acento); }
.logo svg { width: 22px; height: 22px; }
.marca { margin: 0; font-size: 1.2rem; font-weight: 700; letter-spacing: -0.01em; }
.marca a { color: var(--acento); text-decoration: none; }
.lat-cuerpo { padding: 0 12px; }
.aviso-global { padding: 0 12px 8px; }
.aviso-global .msg { margin: 0; }
.lat-video { margin: 0; padding: 0 16px 10px; font-size: .9rem; }
.lat-video a { color: var(--acento); font-weight: 600; text-decoration: none; }
.lat-video a:hover { text-decoration: underline; text-underline-offset: 3px; }
.resumen-video { white-space: pre-wrap; line-height: 1.55; margin: 0; }
.uso { margin: 0 12px 8px; border-radius: var(--radio-s); background: var(--barra); font-size: .9rem; }
.uso summary { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 0 8px; padding: 10px 14px; cursor: pointer; list-style: none; }
.uso summary::-webkit-details-marker { display: none; }
.uso summary::after { content: ""; grid-row: 1 / span 2; grid-column: 2; width: 8px; height: 8px; margin-right: 4px; border: solid var(--suave); border-width: 0 2px 2px 0; transform: rotate(45deg); transition: transform .15s ease-out; }
.uso details[open] summary::after { transform: rotate(-135deg); }
.uso summary:focus-visible { outline: 2px solid var(--acento); outline-offset: -2px; border-radius: var(--radio-s); }
.uso-titulo { font-weight: 600; }
.uso-hoy { color: var(--suave); }
.uso ul { list-style: none; margin: 0; padding: 0 14px 4px; color: var(--suave); }
.uso li { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; font-variant-numeric: tabular-nums; }
.uso-nota { margin: 0; padding: 4px 14px 10px; color: var(--suave); font-size: .85rem; }
.sync { margin: 0 12px 8px; padding: 10px 14px; border-radius: var(--radio-s); background: var(--barra); font-size: .9rem; }
.sync.error { background: var(--error-suave); color: var(--error); }
.sync.ok { background: var(--chip-bg); color: var(--chip-fg); }
.sync p { margin: 0; }
.sync-titulo { font-weight: 600; }
.sync .suave { color: inherit; opacity: .85; }
.sync progress { display: block; width: 100%; height: 6px; margin: 8px 0 6px; border: 0; border-radius: 999px; overflow: hidden; appearance: none; -webkit-appearance: none; background: var(--avatar-bg); accent-color: var(--acento); }
.sync progress::-webkit-progress-bar { background: var(--avatar-bg); }
.sync progress::-webkit-progress-value { background: var(--acento); border-radius: 999px; }
.sync progress::-moz-progress-bar { background: var(--acento); border-radius: 999px; }

h1 { margin: 0; font-size: 1.05rem; line-height: 1.25; font-weight: 600; overflow-wrap: anywhere; text-wrap: balance; }
.suave { color: var(--suave); font-size: .85rem; margin: 2px 0 0; }
.volver { flex: none; display: inline-grid; place-items: center; width: 44px; height: 44px; margin: 0 -6px 0 -8px; color: var(--acento); text-decoration: none; border-radius: 50%; }
.volver:hover { background: var(--hover); }
.volver svg { width: 24px; height: 24px; }

.msg { padding: 12px 14px; border-radius: var(--radio-s); background: var(--barra); font-size: .95rem; }
.msg.error { background: var(--error-suave); color: var(--error); }
.msg.ok { background: var(--chip-bg); color: var(--chip-fg); }
.msg p { margin: 0 0 10px; }
.msg p:last-child { margin: 0; }
.msg .boton { width: 100%; }
.msg .acciones-msg { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.msg .acciones-msg .boton { width: auto; flex: 1 1 12rem; max-width: 18rem; }
.msg .pista { color: var(--suave); font-size: .9rem; }

.campo { display: grid; gap: 6px; margin-bottom: 12px; }
label, legend { font-weight: 600; font-size: .85rem; }
fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
input[type="date"], input[type="search"], input[type="url"] {
  width: 100%; min-width: 0; min-height: 44px; padding: 8px 14px; background: var(--barra);
  border: 1px solid transparent; border-radius: var(--radio-s);
}
input[type="date"], input[type="url"] { background: var(--superficie); border-color: var(--borde); }
input:hover { border-color: var(--suave); }
input:focus { border-color: var(--acento); }
.busca { position: relative; }
.busca svg { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); width: 18px; height: 18px; color: var(--suave); pointer-events: none; }
.busca input { padding-left: 42px; border-radius: 999px; }
#ayuda-busqueda { margin: 8px 4px 6px; }

.chips { display: inline-flex; flex-wrap: wrap; gap: 2px; max-width: 100%; padding: 3px; border-radius: 22px; background: var(--barra); }
.chips input { position: absolute; opacity: 0; pointer-events: none; }
.chip {
  display: inline-grid; place-items: center; min-height: 40px; padding: 0 16px; text-align: center;
  border-radius: 999px; background: transparent; color: var(--suave); font-size: .9rem; font-weight: 600; cursor: pointer;
  transition: background .15s, color .15s;
}
.chip:hover { background: var(--hover); color: var(--texto); }
.chips input:checked + .chip { background: var(--chip-bg); color: var(--chip-fg); }
.chips input:focus-visible + .chip { outline: 2px solid var(--acento); outline-offset: 2px; }
.filtros { margin: 10px 0 0; }
#rango { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; margin-top: 12px; }
#rango .campo { margin: 0; }

.boton {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 22px;
  border-radius: 999px; border: 1px solid transparent; font-weight: 650; cursor: pointer; text-decoration: none;
  transition: background .15s, border-color .15s, opacity .15s;
}
.primario { background: var(--acento); color: var(--sobre-acento); }
.primario:hover:not(:disabled) { background: var(--acento-hover); }
.secundario { background: transparent; border-color: var(--acento); color: var(--acento); }
.secundario:hover:not(:disabled) { background: var(--chip-bg); }
.terciario { background: transparent; color: var(--acento); }
.terciario:hover:not(:disabled) { background: var(--chip-bg); }
.enlace { min-height: 44px; padding: 0; background: none; border: 0; color: var(--acento); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.boton:disabled { opacity: .55; cursor: not-allowed; }
.boton[data-cargando="true"]::before {
  content: ""; width: 16px; height: 16px; border-radius: 50%;
  border: 2px solid currentColor; border-right-color: transparent; animation: gira .8s linear infinite;
}
@keyframes gira { to { transform: rotate(360deg); } }
#estado { margin-top: 12px; }
#estado:empty { display: none; }
#mas { width: calc(100% - 32px); margin: 8px 16px 0; }

.filas { list-style: none; margin: 0; padding: 0; }
.fila { position: relative; display: flex; align-items: center; gap: 14px; min-height: 72px; padding: 10px 16px; color: inherit; text-decoration: none; }
.fila::after { content: ""; position: absolute; left: 78px; right: 0; bottom: 0; border-bottom: 1px solid var(--borde); }
.fila:hover { background: var(--hover); }
.fila[aria-current="page"] { background: var(--barra); }
.avatar {
  position: relative; overflow: hidden; flex: none; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%;
  background: var(--avatar-bg); color: var(--avatar-fg); font-weight: 600; font-size: 1.1rem;
}
.avatar svg { width: 24px; height: 24px; }
.foto-perfil { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.datos { flex: 1; min-width: 0; display: grid; gap: 1px; }
.fila-alta { display: flex; align-items: baseline; gap: 8px; }
.hora { flex: none; margin-left: auto; color: var(--suave); font-size: .75rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nombre { flex: 1; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; line-clamp: 1; overflow: hidden; overflow-wrap: anywhere; font-weight: 500; font-size: 1rem; line-height: 1.3; }
.detalle-fila { color: var(--suave); font-size: .85rem; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.flecha { flex: none; width: 18px; height: 18px; color: var(--suave); }
.vacio { margin: 12px; padding: 18px 16px; background: var(--barra); border-radius: var(--radio); }
.vacio p { margin: 0 0 6px; }

/* Detalle de un chat: barra superior, barra de periodo y, debajo, el resultado sobre el fondo del chat. */
.detalle { background: var(--fondo-chat); }
.detalle-vacio { display: none; }
.det-barra { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 8px 16px; background: var(--barra); border-bottom: 1px solid var(--borde); }
.det-barra .avatar { width: 40px; height: 40px; font-size: 1rem; }
.det-barra .avatar svg { width: 20px; height: 20px; }
.det-cab { min-width: 0; }
.det-cab .suave { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#form-resumen { padding: 12px 16px; background: var(--lateral); border-bottom: 1px solid var(--borde); }
.barra-form { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.acciones-form { display: flex; flex-wrap: wrap; gap: 8px; }
.barra-form legend { padding: 0; margin: 0 0 6px; font-size: .8rem; font-weight: 600; color: var(--suave); }
.barra-form fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
.ultimo { margin: 10px 0 0; font-size: .875rem; color: var(--suave); }
.ultimo .enlace { min-height: 0; }
#vista { display: none; }
#form-video { display: grid; gap: 10px; max-width: 36rem; margin: 16px; padding: 16px; background: var(--lateral); border-radius: var(--radio); }
.det-video { padding: 0 0 16px; }
#estado-video { margin: 0 16px; }
.pie { padding: 16px 16px 0; color: var(--suave); font-size: .78rem; }
.detalle .pie { padding: 16px; }

@media (max-width: 899px) {
  .app.con-chat .lateral { display: none; }
  .app:not(.con-chat) .detalle { display: none; }
  .detalle { min-height: 100dvh; }
  .acciones-form { display: grid; grid-template-columns: 1fr; width: 100%; }
  .acciones-form .boton { width: 100%; }
  .solo-escritorio { display: none; }
}
@media (min-width: 900px) {
  html, body { height: 100%; overflow: hidden; }
  .app { display: grid; grid-template-columns: 360px minmax(0, 1fr); height: 100dvh; min-height: 0; }
  .lateral { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--borde); padding-bottom: 0; }
  .lat-lista { flex: 1; min-height: 0; overflow-y: auto; padding: 0; }
  .detalle { display: flex; flex-direction: column; min-height: 0; padding: 0; }
  .detalle-vacio { display: grid; flex: 1; place-content: center; text-align: center; color: var(--suave); padding-bottom: 80px; background: var(--bg); }
  .vacio-logo { display: inline-grid; place-items: center; width: 88px; height: 88px; margin-bottom: 20px; border-radius: 50%; background: var(--barra); color: var(--acento); }
  .vacio-logo svg { width: 40px; height: 40px; }
  .detalle-vacio h2 { margin: 0 0 8px; font-size: 1.6rem; font-weight: 300; color: var(--texto); }
  .detalle-vacio p { margin: 0; }
  .solo-movil, .volver.solo-movil { display: none; }
  .flecha { display: none; }
  .chip { min-height: 36px; padding: 0 14px; }
  .boton { min-height: 38px; padding: 0 20px; }
  input[type="date"], input[type="search"], input[type="url"] { min-height: 38px; }
  #vista { display: block; flex: 1; min-height: 0; background: var(--fondo-chat); }
  #vista[hidden] { display: none !important; }
  #marco { display: block; width: 100%; height: 100%; border: 0; background: var(--fondo-chat); color-scheme: light dark; }
  #vista-ayuda { flex: 1; display: grid; place-content: center; text-align: center; color: var(--suave); padding-bottom: 80px; margin: 0; }
}
@media (min-width: 900px) { #vista-ayuda[hidden] { display: none !important; } }
@media (max-width: 899px) { #vista-ayuda { margin: 0; padding: 40px 24px; text-align: center; color: var(--suave); } }
.msg.progreso .tit { margin: 0 0 8px; font-weight: 600; }
.msg.progreso .tiempo { color: var(--suave); font-weight: 400; font-variant-numeric: tabular-nums; }
.pasos { list-style: none; margin: 0 0 10px; padding: 0; }
.pasos li { position: relative; padding: 6px 0 6px 28px; color: var(--suave); }
.pasos li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 16px; height: 16px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--borde); }
.pasos li.hecho { color: var(--texto); }
.pasos li.hecho::before { background: var(--acento); border-color: var(--acento); }
.pasos li.hecho::after { content: ""; position: absolute; left: 8px; top: 11px; width: 4px; height: 8px; border: solid var(--sobre-acento); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.pasos li.activo { color: var(--texto); font-weight: 600; }
.pasos li.activo::before { border-color: var(--acento); border-right-color: transparent; animation: gira .8s linear infinite; }
.pasos .det { font-weight: 400; color: var(--suave); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; animation: none !important; }
  .pasos li.activo::before { animation: none; border-right-color: var(--acento); }
}
`;

const JS_LISTA = String.raw`
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // Foto de perfil: si no carga (el chat no tiene) se quita y queda la inicial de debajo.
  const quitarFoto = (i) => i.parentNode && i.parentNode.removeChild(i);
  addEventListener('error', (e) => { if (e.target && e.target.matches && e.target.matches('img.foto-perfil')) quitarFoto(e.target); }, true);
  $$('img.foto-perfil').forEach((i) => { if (i.complete && i.naturalWidth === 0) quitarFoto(i); });
  // Filtro local: sin red. Ignora mayúsculas y acentos.
  const sinAcentos = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const LIMITE = 40;
  const entrada = $('#buscar');
  const mas = $('#mas');
  if (!entrada) return;
  let limite = LIMITE;
  const filtroActual = () => (document.querySelector('input[name="filtro"]:checked') || {}).value || 'todos';
  function buscar(reiniciar) {
    if (reiniciar) limite = LIMITE;
    const q = sinAcentos(entrada.value.trim());
    const filtro = filtroActual();
    let total = 0, mostradas = 0;
    $$('#lista li').forEach((f) => {
      if (f._k === undefined) f._k = sinAcentos(f.dataset.buscar);
      const tipoOk = filtro === 'todos' || (filtro === 'grupos') === (f.dataset.tipo === 'grupo');
      const ok = tipoOk && (q === '' || f._k.includes(q));
      if (ok) total += 1;
      f.hidden = !ok || mostradas >= limite;
      if (ok && mostradas < limite) mostradas += 1;
    });
    const ayuda = $('#ayuda-busqueda');
    if (total === 0) ayuda.textContent = 'Sin coincidencias. Prueba con otra parte del nombre o del número.';
    else if (total > mostradas) ayuda.textContent = 'Mostrando ' + mostradas + ' de ' + total + '.';
    else ayuda.textContent = total + (total === 1 ? ' chat.' : ' chats.');
    mas.hidden = total <= mostradas;
  }
  // Al cambiar de chat la página se recarga: se recuerda el scroll y la búsqueda de la lista.
  const lista = $('.lat-lista');
  try {
    const guardado = JSON.parse(sessionStorage.getItem('lateral') || '{}');
    if (guardado.q) entrada.value = guardado.q;
    if (guardado.f) { const r = document.querySelector('input[name="filtro"][value="' + guardado.f + '"]'); if (r) r.checked = true; }
  } catch { /* sin almacenamiento: no pasa nada */ }
  entrada.addEventListener('input', () => buscar(true));
  $$('input[name="filtro"]').forEach((x) => x.addEventListener('change', () => buscar(true)));
  mas.addEventListener('click', () => { limite += LIMITE; buscar(false); });
  buscar(true);
  if (lista) {
    try { lista.scrollTop = Number(JSON.parse(sessionStorage.getItem('lateral') || '{}').y) || 0; } catch { /* igual */ }
    const activa = $('.fila[aria-current="page"]');
    if (activa && !(lista.scrollTop > 0)) activa.scrollIntoView({ block: 'center' });
    $$('.fila').forEach((a) => a.addEventListener('click', () => {
      try { sessionStorage.setItem('lateral', JSON.stringify({ y: lista.scrollTop, q: entrada.value, f: filtroActual() })); } catch { /* igual */ }
    }));
  }

  // Escritorio: elegir un chat cambia solo el detalle (lista, búsqueda y scroll se quedan donde están).
  // En móvil, con teclas modificadoras o si algo falla, el enlace navega como siempre.
  const escritorio = () => window.matchMedia('(min-width: 900px)').matches;
  let turno = 0;
  async function abrirChat(url, empujar) {
    const mio = (turno += 1);
    const actual = $('main.detalle');
    actual.style.opacity = '.55';
    try {
      const r = await fetch(url, { headers: { accept: 'text/html' } });
      if (!r.ok) throw new Error('estado ' + r.status);
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const nuevo = doc.querySelector('main.detalle');
      if (!nuevo) throw new Error('sin detalle');
      if (mio !== turno) return; // otra elección más reciente ya ganó
      actual.replaceWith(document.importNode(nuevo, true));
      $('.app').className = doc.querySelector('.app').className;
      document.title = doc.title;
      const marcada = doc.querySelector('.fila[aria-current="page"]');
      $$('.fila').forEach((a) => {
        if (marcada && a.getAttribute('href') === marcada.getAttribute('href')) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      if (empujar) history.pushState({ chat: true }, '', url);
      if (window.iniciarChat && document.getElementById('form-resumen')) window.iniciarChat();
    } catch {
      actual.style.opacity = '';
      window.location.href = url;
    }
  }
  const lateral = $('.lateral');
  if (lateral) {
    lateral.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a.fila');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !escritorio()) return;
      e.preventDefault();
      abrirChat(a.getAttribute('href'), true);
    });
    window.addEventListener('popstate', () => { if (escritorio()) abrirChat(location.pathname + location.search, false); });
  }
})();
`;

// Se puede iniciar más de una vez: al cambiar de chat en escritorio solo se reemplaza el detalle y se vuelve a llamar.
const JS_CHAT = String.raw`
window.iniciarChat = () => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const post = (ruta, cuerpo) => fetch(ruta, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const form = $('#form-resumen');
  const estado = $('#estado');
  function mensaje(tipo, texto) {
    estado.replaceChildren();
    const m = document.createElement('div');
    m.className = 'msg ' + tipo;
    m.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    const p = document.createElement('p');
    p.textContent = texto;
    m.append(p);
    estado.append(m);
    return m;
  }
  // Si algo falla en el navegador, que se vea escrito en pantalla en vez de quedarse mudo.
  // Los oyentes se ponen una sola vez y escriben en el aviso del chat que esté abierto.
  window.mensajeChat = mensaje;
  if (!window.erroresChat) {
    window.erroresChat = true;
    window.addEventListener('error', (e) => { if (!(e.target && e.target.tagName === 'IMG')) window.mensajeChat('error', 'Error en la página: ' + e.message + '. Recárgala; si sigue igual, avisa a quien la mantiene.'); });
    window.addEventListener('unhandledrejection', () => window.mensajeChat('error', 'Algo falló al comunicarse con el servicio. Recarga la página e intenta de nuevo.'));
  }

  const escritorio = () => window.matchMedia('(min-width: 900px)').matches;
  // En escritorio el resultado se muestra a la derecha; en móvil se navega en la misma pestaña.
  function abrir(url) {
    if (!escritorio()) { window.location.href = url; return false; }
    $('#marco').src = url;
    $('#vista').hidden = false;
    const ayuda = $('#vista-ayuda');
    if (ayuda) ayuda.hidden = true;
    return true;
  }

  const rango = $('#rango');
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dia = (mas) => { const d = new Date(); d.setDate(d.getDate() + mas); return d; };
  form.elements.desde.value = form.elements.hasta.value = iso(dia(0));
  const alternar = () => { rango.hidden = form.elements.periodo.value !== 'rango'; };
  $$('input[name="periodo"]').forEach((r) => r.addEventListener('change', alternar));
  // "Usar el último día con mensajes": deja el rango en ese día.
  const sugerido = $('[data-dia]');
  if (sugerido) sugerido.addEventListener('click', () => {
    $('#p-rango').checked = true;
    form.elements.desde.value = form.elements.hasta.value = sugerido.dataset.dia;
    alternar();
    $('#generar').focus();
  });
  function periodo() {
    const v = form.elements.periodo.value;
    if (v === 'hoy') return [iso(dia(0)), iso(dia(0)), 'hoy'];
    if (v === 'ayer') return [iso(dia(-1)), iso(dia(-1)), 'ayer'];
    if (v === '7dias') return [iso(dia(-6)), iso(dia(0)), 'los últimos 7 días'];
    return [form.elements.desde.value, form.elements.hasta.value, 'ese rango'];
  }
  function validar() {
    const [desde, hasta, cuando] = periodo();
    if (!desde || !hasta) { mensaje('error', 'Elige las dos fechas del rango.'); return null; }
    if (desde > hasta) { mensaje('error', 'La fecha inicial no puede ser posterior a la final.'); return null; }
    return { desde, hasta, cuando };
  }
  $('#ver-conversacion').addEventListener('click', () => {
    const p = validar();
    if (!p) return;
    const q = new URLSearchParams({ chat: form.dataset.chat, desde: p.desde, hasta: p.hasta });
    abrir('/conversacion?' + q.toString());
  });
  // "hace 5 min", "hace 2 h" o "el 15 dic": cuándo se generó el resumen que ya existía.
  function hace(iso) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (!Number.isFinite(min)) return 'antes';
    if (min < 1) return 'hace un momento';
    if (min < 60) return 'hace ' + min + ' min';
    if (min < 1440) return 'hace ' + Math.round(min / 60) + ' h';
    return 'el ' + new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  }
  // Mientras se genera: los pasos reales (el servicio dice en cuál va), con contadores y el tiempo que lleva.
  const PASOS = [
    ['cargando', 'Cargar los audios y las imágenes del historial'],
    ['transcribiendo', 'Transcribir los audios y describir las imágenes'],
    ['resumiendo', 'Resumir con IA'],
    ['guardando', 'Guardar el reporte'],
  ];
  const reloj = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function seguirAvance(p, inicio) {
    let tarjeta = null;
    let tiempo = null;
    const lis = {};
    const vistos = new Set();
    function construir() {
      tarjeta = mensaje('progreso', '');
      tarjeta.replaceChildren();
      const tit = document.createElement('p');
      tit.className = 'tit';
      tit.append('Preparando el resumen ');
      tiempo = document.createElement('span');
      tiempo.className = 'tiempo';
      tit.append(tiempo);
      const ol = document.createElement('ol');
      ol.className = 'pasos';
      for (const [fase, texto] of PASOS) {
        const li = document.createElement('li');
        li.append(texto);
        const det = document.createElement('span');
        det.className = 'det';
        li.append(det);
        lis[fase] = li;
        ol.append(li);
      }
      const pista = document.createElement('p');
      pista.className = 'pista';
      pista.textContent = 'Si hay audios tarda un par de minutos. No cierres esta pantalla.';
      tarjeta.append(tit, ol, pista);
    }
    function pintar(d) {
      if (!d || !d.fase) return;
      if (!tarjeta) construir();
      const actual = PASOS.findIndex((x) => x[0] === d.fase);
      if (actual >= 0) vistos.add(d.fase);
      PASOS.forEach(([fase], i) => {
        const li = lis[fase];
        li.className = i < actual ? 'hecho' : i === actual ? 'activo' : '';
        li.hidden = i < actual && !vistos.has(fase);
        if (i === actual) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        li.querySelector('.det').textContent = i === actual && d.total ? ' · ' + d.hecho + ' de ' + d.total : '';
      });
    }
    const consulta = new URLSearchParams({ chat: form.dataset.chat, desde: p.desde, hasta: p.hasta });
    const ciclo = setInterval(async () => {
      if (tiempo) tiempo.textContent = reloj(Date.now() - inicio);
      try {
        const r = await fetch('/resumen/estado?' + consulta.toString(), { cache: 'no-store' });
        if (r.ok) pintar(await r.json());
      } catch (e) { /* si falla la consulta, el resultado lo da la petición principal */ }
    }, 1200);
    return () => clearInterval(ciclo);
  }
  // Pedir otra vez el mismo periodo abre el resumen que ya existe sin gastar; solo "Volver a generar" lo rehace.
  async function generar(regenerar) {
    const p = validar();
    if (!p) return;
    const boton = $('#generar');
    boton.disabled = true;
    boton.dataset.cargando = 'true';
    boton.textContent = 'Generando…';
    mensaje('', regenerar
      ? 'Generando el resumen de nuevo. Puede tardar un par de minutos.'
      : 'Buscando el resumen. Si no existe, se cargan y transcriben los audios y se arma. Puede tardar un par de minutos.');
    const dejarDeSeguir = seguirAvance(p, Date.now());
    try {
      const r = await post('/resumen', { chat: form.dataset.chat, desde: p.desde, hasta: p.hasta, ...(regenerar ? { regenerar: true } : {}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'respuesta ' + r.status);
      if (d.reutilizado) {
        const nuevos = d.nuevos > 0 ? 'Hay ' + d.nuevos + (d.nuevos === 1 ? ' mensaje nuevo' : ' mensajes nuevos') + ' desde entonces.' : 'No hay mensajes nuevos desde entonces.';
        const m = mensaje('info', 'Ya tenías este resumen, generado ' + hace(d.creado) + '. ' + nuevos);
        const pista = document.createElement('p');
        pista.className = 'pista';
        pista.textContent = 'Abrirlo es sin gastar. «Volver a generar» lo pide otra vez a Gemini y sí gasta.';
        const acciones = document.createElement('div');
        acciones.className = 'acciones-msg';
        const rehacer = document.createElement('button');
        rehacer.type = 'button';
        rehacer.className = 'boton secundario regenerar';
        rehacer.textContent = 'Volver a generar';
        rehacer.addEventListener('click', () => generar(true));
        if (escritorio()) abrir(d.url);
        else {
          const a = document.createElement('a');
          a.className = 'boton primario';
          a.href = d.url;
          a.textContent = 'Abrir reporte';
          acciones.append(a);
          setTimeout(() => a.focus(), 0);
        }
        acciones.append(rehacer);
        m.append(pista, acciones);
      } else if (escritorio()) {
        estado.replaceChildren();
        abrir(d.url);
      } else {
        const m = mensaje('ok', 'Resumen de ' + form.dataset.nombre + ' de ' + p.cuando + ' listo.');
        const a = document.createElement('a');
        a.className = 'boton primario';
        a.href = d.url;
        a.textContent = 'Abrir reporte';
        m.append(a);
        a.focus();
      }
    } catch (err) {
      const motivo = err && err.message ? ' Motivo: ' + err.message + '.' : '';
      mensaje('error', 'No se pudo generar el resumen.' + motivo + ' Intenta de nuevo; si sigue fallando, revisa que el servicio esté encendido.');
    } finally {
      dejarDeSeguir();
      boton.disabled = false;
      delete boton.dataset.cargando;
      boton.textContent = 'Generar resumen';
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); generar(false); });
};
if (document.getElementById('form-resumen')) window.iniciarChat();
`;

const GLOBO = '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12h5"/>';
const svg = (interior) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${interior}</svg>`;
const FAVICON = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#008069"/><g transform="translate(4 4)" fill="none" stroke="#fff" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${GLOBO}</g></svg>`);
const ICONO_GRUPO = '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.5-3 2.8-5 5.5-5s5 2 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2c2.4.2 4.2 1.9 4.7 4.3"/>';
const ICONO_BUSCAR = svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const ICONO_FLECHA = svg('<path d="m9 6 6 6-6 6"/>').replace('<svg ', '<svg class="flecha" ');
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

const pie = (version) => `<footer class="pie">Resumen de WhatsApp v${escaparHtml(version)} · Desarrollado por JP</footer>`;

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
<span class="datos"><span class="fila-alta"><span class="nombre">${nombre}</span><span class="hora">${escaparHtml(etiquetaReciente(c.ultimo, ahora))}</span></span><span class="detalle-fila">${escaparHtml(plural(c.total))}</span></span>
${ICONO_FLECHA}</a></li>`;
}

// Avance de la sincronización del historial. Lee /sincronizacion: cada 5 s mientras sincroniza, cada 30 s si no.
const JS_SYNC = String.raw`
(() => {
  const caja = document.querySelector('#sync');
  const titulo = caja.querySelector('#sync-titulo');
  const barra = caja.querySelector('#sync-barra');
  const detalle = caja.querySelector('#sync-detalle');
  const num = (n) => n.toLocaleString('es');
  const hace = (s) => (s < 60 ? 'hace un momento' : s < 3600 ? 'hace ' + Math.round(s / 60) + ' min' : 'hace ' + Math.round(s / 3600) + ' h');
  function pintar(v) {
    caja.hidden = v.estado === 'sin-datos';
    if (caja.hidden) return;
    const guardados = num(v.guardados) + (v.guardados === 1 ? ' mensaje guardado' : ' mensajes guardados');
    const conPorcentaje = v.progreso !== null;
    caja.className = 'sync' + (v.estado === 'fallo' || v.estado === 'detenido' ? ' error' : v.estado === 'terminado' ? ' ok' : '');
    barra.hidden = !conPorcentaje || v.estado === 'fallo' || v.estado === 'terminado';
    if (!barra.hidden) barra.value = v.progreso;
    if (v.estado === 'sincronizando') {
      titulo.textContent = 'Sincronizando el historial' + (conPorcentaje ? ' · ' + v.progreso + ' %' : '');
      detalle.textContent = (v.faltanMin ? 'Faltan unos ' + v.faltanMin + ' min · ' : '') + guardados;
    } else if (v.estado === 'terminado') {
      titulo.textContent = 'Sincronización terminada';
      detalle.textContent = 'Terminó ' + hace(v.hace) + ' · ' + guardados;
    } else if (v.estado === 'detenido') {
      titulo.textContent = 'La sincronización se detuvo' + (conPorcentaje ? ' en ' + v.progreso + ' %' : '');
      detalle.textContent = 'Último lote ' + hace(v.hace) + '. Revisa que WhatsApp esté conectado. ' + guardados;
    } else {
      titulo.textContent = 'La sincronización falló';
      detalle.textContent = v.error + ' (' + hace(v.hace) + '). ' + guardados;
    }
  }
  async function ciclo() {
    let espera = 30000;
    try {
      const r = await fetch('/sincronizacion', { cache: 'no-store' });
      if (r.ok) {
        const v = await r.json();
        pintar(v);
        if (v.estado === 'sincronizando') espera = 5000;
      }
    } catch { /* sin conexión con el servicio: se reintenta */ }
    setTimeout(ciclo, espera);
  }
  ciclo();
})();
`;

// La columna izquierda: buscador, filtro y lista. Igual en la pantalla inicial y en cada chat.
const JS_USO = String.raw`
(() => {
  const caja = document.getElementById('uso');
  if (!caja) return;
  const NOMBRES = { transcripcion: 'Transcripciones', resumen: 'Resúmenes', imagen: 'Imágenes', video: 'Videos' };
  const dolares = (n) => n > 0 && n < 0.01 ? 'menos de US$ 0.01' : 'US$ ' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  async function leer() {
    try {
      const r = await fetch('/uso', { headers: { accept: 'application/json' } });
      if (!r.ok) return;
      const v = await r.json();
      if (!v.mes || v.mes.llamadas === 0) { caja.hidden = true; return; }
      const filas = Object.entries(v.mes.porTipo).sort((a, b) => b[1].costo - a[1].costo).map(([tipo, t]) => {
        const li = document.createElement('li');
        const a = document.createElement('span'); a.textContent = NOMBRES[tipo] || tipo;
        const b = document.createElement('span'); b.textContent = t.llamadas + ' · ' + dolares(t.costo);
        li.append(a, b);
        return li;
      });
      const titulo = document.createElement('span'); titulo.className = 'uso-titulo';
      titulo.textContent = 'Gemini este mes · ' + dolares(v.mes.costo);
      const hoy = document.createElement('span'); hoy.className = 'uso-hoy';
      hoy.textContent = 'Hoy ' + dolares(v.hoy.costo);
      const resumen = document.createElement('summary'); resumen.append(titulo, hoy);
      const lista = document.createElement('ul'); lista.append(...filas);
      const nota = document.createElement('p'); nota.className = 'uso-nota';
      nota.textContent = 'Estimado con precios de lista.';
      const det = document.createElement('details');
      det.open = !!caja.querySelector('details[open]'); // un refresco no cierra lo que el usuario abrió
      det.append(resumen, lista, nota);
      caja.replaceChildren(det);
      caja.hidden = false;
    } catch { /* el gasto es un extra: si falla, el bloque no estorba */ }
  }
  leer();
  setInterval(leer, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) leer(); });
})();
`;

function lateral(chats, version, aviso, ahora, activo, conVideo = false) {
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
<div class="lat-cab"><span class="logo">${svg(GLOBO)}</span><p class="marca"><a href="/">Resumen de WhatsApp</a></p></div>
<div class="aviso-global"><p id="aviso" class="msg error" role="alert"${aviso ? '' : ' hidden'}>${escaparHtml(aviso)}</p></div>
<div id="sync" class="sync" role="status" aria-live="polite" hidden><p class="sync-titulo" id="sync-titulo"></p><progress id="sync-barra" max="100" hidden></progress><p class="suave" id="sync-detalle"></p></div>
<script>${JS_SYNC}</script>
<div id="uso" class="uso" role="status" hidden></div>
<script>${JS_USO}</script>
${conVideo ? `<p class="lat-video"><a href="/video"${activo === 'video' ? ' aria-current="page"' : ''}>Resumir un video de Instagram</a></p>` : ''}
${cuerpo}
${pie(version)}
</aside>`;
}

const JS_VIDEO = String.raw`
(() => {
  const form = document.querySelector('#form-video');
  const estado = document.querySelector('#estado-video');
  const boton = form.querySelector('button[type=submit]');
  function mostrar(tipo, texto) {
    estado.replaceChildren();
    const m = document.createElement('div');
    m.className = 'msg ' + tipo;
    m.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    const p = document.createElement(tipo === 'ok' ? 'div' : 'p');
    if (tipo === 'ok') p.className = 'resumen-video';
    p.textContent = texto;
    m.append(p);
    estado.append(m);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = form.elements.url.value.trim();
    if (!url) return mostrar('error', 'Pega el enlace del video de Instagram.');
    boton.disabled = true;
    mostrar('info', 'Bajando y resumiendo el video. Puede tardar un minuto…');
    try {
      const r = await fetch('/video/resumen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) mostrar('ok', d.resumen);
      else mostrar('error', d.error || 'No se pudo resumir el video.');
    } catch {
      mostrar('error', 'No se pudo comunicar con el servicio. Intenta de nuevo.');
    } finally {
      boton.disabled = false;
    }
  });
})();
`;

export function paginaVideo(chats, version, ahora = new Date()) {
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, '', ahora, 'video', true)}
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
export function pagina(chats, version, aviso = '', ahora = new Date(), conVideo = false) {
  const cuerpo = `<div class="app">
${lateral(chats, version, aviso, ahora, null, conVideo)}
<main class="detalle detalle-vacio solo-escritorio"><div><span class="vacio-logo">${svg(GLOBO)}</span><h2>Elige un chat</h2><p>Su resumen o su conversación aparecen aquí.</p></div></main>
</div>`;
  return documento('Resumen de WhatsApp', cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_CHAT}</script>`);
}

// c: { jid, nombre, esGrupo, total, primero, ultimo, hoy }  hoy: ¿hay mensajes de hoy?
// chats: la misma lista de la pantalla inicial, para mostrarla a la izquierda.
export function paginaChat(c, version, ahora = new Date(), chats = [], conVideo = false, aviso = '') {
  const nombre = escaparHtml(c.nombre);
  const meta = `${plural(c.total)}, ${escaparHtml(etiquetaRango(c.primero, c.ultimo))}`;
  const dia = diaLocal(c.ultimo);
  const sugerencia = c.hoy ? '' : `<p class="ultimo">Hoy no hay mensajes. El último fue ${escaparHtml(etiquetaReciente(c.ultimo, ahora))}. <button type="button" class="enlace" data-dia="${escaparHtml(dia)}">Usar ese día</button></p>`;
  const cuerpo = `<div class="app con-chat">
${lateral(chats, version, aviso, ahora, c.jid, conVideo)}
<main class="detalle">
<header class="det-barra"><a class="volver solo-movil" href="/" aria-label="Todos los chats">${ICONO_ATRAS}</a>
${avatar(c)}
<div class="det-cab"><h1>${nombre}</h1><p class="suave">${meta}</p></div></header>
<form id="form-resumen" data-chat="${escaparHtml(c.jid)}" data-nombre="${nombre}" novalidate aria-label="Pedir un resumen">
<div class="barra-form">
<fieldset><legend>Periodo</legend>
<div class="chips">
<input type="radio" name="periodo" value="hoy" id="p-hoy" checked><label class="chip" for="p-hoy">Hoy</label>
<input type="radio" name="periodo" value="ayer" id="p-ayer"><label class="chip" for="p-ayer">Ayer</label>
<input type="radio" name="periodo" value="7dias" id="p-7dias"><label class="chip" for="p-7dias">7 días</label>
<input type="radio" name="periodo" value="rango" id="p-rango"><label class="chip" for="p-rango">Otro rango</label>
</div></fieldset>
<div class="acciones-form">
<button type="submit" class="boton primario" id="generar">Generar resumen</button>
<button type="button" class="boton terciario" id="ver-conversacion">Ver conversación<span aria-hidden="true">&nbsp;›</span></button>
</div>
</div>
${sugerencia}
<div id="rango" hidden>
<div class="campo"><label for="desde">Desde</label><input type="date" id="desde" name="desde"></div>
<div class="campo"><label for="hasta">Hasta</label><input type="date" id="hasta" name="hasta"></div>
</div>
<div id="estado" aria-live="polite"></div>
</form>
<p id="vista-ayuda">Elige el periodo y pide el resumen, o abre la conversación. Aparecerá aquí.</p>
<div id="vista" hidden><iframe id="marco" title="Resumen o conversación"></iframe></div>
</main>
</div>`;
  return documento(c.nombre, cuerpo, `<script>${JS_LISTA}</script>\n<script>${JS_CHAT}</script>`);
}
