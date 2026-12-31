// Prueba de navegador del panel: datos FICTICIOS + Chrome real por CDP. Sin dependencias.
// Uso: npm run e2e [carpeta-de-capturas] [vacio]
//   Requiere Google Chrome (otra ruta con CHROME_PATH). "vacio" prueba el panel sin ningún mensaje guardado.
// Falla con código 1 si alguna comprobación no se cumple. Guarda capturas en claro y oscuro,
// móvil y escritorio, en e2e/capturas (ignorada por git).
import { paginaDeChrome } from './chrome.mjs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = new URL('../src/', import.meta.url).href;
const { crearPanel } = await import(SRC + 'panel.js');

const argumentos = process.argv.slice(2);
const vacio = argumentos.includes('vacio');
const SALIDA = argumentos.find((a) => a !== 'vacio') ?? join(dirname(fileURLToPath(import.meta.url)), 'capturas');
await mkdir(SALIDA, { recursive: true });

// Datos ficticios: nombres largos, un contacto con ID privado, nombres con símbolos y grupos.
const nombres = ['Ana Beltrán', 'Beto Ríos (Imprenta Beto)', 'Carla Mendoza',
  'Despacho Hernández y Asociados, Contabilidad', 'Eduardo Salas', 'Fernanda Ortiz', 'Gustavo Pérez',
  'Helena Ruiz', 'Iván Castro', 'Julia Navarro', 'Karla Soto', 'Luis Mora', 'María José Fuentes',
  'Nadia Campos', 'Óscar Vidal', 'Paola Reyes', 'Quim Aguirre', 'Rosa Lima', 'Sergio Dávila', 'Tania Cruz'];
const contactos = nombres.map((n, i) => ({ jid: `52155500000${String(i).padStart(2, '0')}@s.whatsapp.net`, nombre: n }));
contactos.push({ jid: '900000000000001@lid', nombre: 'Contacto con ID privado' });
for (let i = 0; i < 40; i++) contactos.push({ jid: `52155511111${String(i).padStart(2, '0')}@s.whatsapp.net`, nombre: `Cliente ${i + 1} Ana` });
contactos.push({ jid: '120363000000000001@g.us', nombre: 'Equipo Ventas', grupo: true },
  { jid: '120363000000000002@g.us', nombre: 'Familia', grupo: true },
  { jid: '120363000000000003@g.us', nombre: 'Proveedores y entregas del mes de noviembre', grupo: true });

// Cada contacto con mensajes guardados; el primero tuvo mensajes hoy y el resto, días atrás.
const ahora = Date.now();
// «Hace una hora» sin salir de hoy: entre las 0:00 y la 1:00 caería en ayer.
const haceUnRatoHoy = Math.max(ahora - 3600000, new Date(ahora).setHours(0, 0, 0, 0));
const chats = contactos.map((c, i) => ({
  chat: c.jid, esGrupo: !!c.grupo, total: 5 + ((i * 37) % 900),
  primero: new Date(ahora - (200 + i) * 86400000).toISOString(),
  ultimo: new Date(i === 0 ? haceUnRatoHoy : ahora - (i + 1) * 3 * 3600000 * 4).toISOString(),
}));
const llamadasGenerar = []; let reutilizar = false;
const quitados = new Map();
const almacen = { leer: async () => [], resumenChats: async () => (vacio ? [] : chats.filter((c) => !quitados.has(c.chat))), formas: async (c) => [c],
  ocultar: async (c, nombre) => quitados.set(c, { estado: 'oculto', nombre }), eliminar: async (c, nombre) => quitados.set(c, { estado: 'eliminado', nombre }),
  restaurar: async (c) => quitados.delete(c), fuera: async () => [...quitados].map(([chat, q]) => ({ chat, ...q })) };

// Estado de la sincronización que ve el panel; la prueba lo cambia para revisar cada caso.
const vistaUso = { mes: { llamadas: 412, costo: 1.2345, porTipo: { transcripcion: { llamadas: 380, costo: 0.8 }, resumen: { llamadas: 20, costo: 0.3 }, imagen: { llamadas: 12, costo: 0.1345 } } }, hoy: { llamadas: 30, costo: 0.12 } };
let vistaSync = { estado: 'sincronizando', progreso: 64, faltanMin: 3, guardados: 12340, recibidos: 15000, hace: 4, error: null };
const marcados = new Set();
const convs = []; let secuencia = 0;
const propios = new Map();
const apodos = { mapa: () => new Map(propios), poner: async (jid, n) => { if (n.trim()) propios.set(jid, n.trim()); else propios.delete(jid); } };
const conversaciones = {
  listar: async () => [...convs].reverse().map((c) => ({ id: c.id, titulo: c.titulo, actualizado: c.actualizado, total: c.mensajes.length })),
  obtener: async (id) => convs.find((c) => c.id === id) ?? null,
  agregar: async ({ id, pregunta, respuesta, fuentes }) => {
    let c = convs.find((x) => x.id === id);
    if (!c) { c = { id: 'c' + (++secuencia), titulo: pregunta, actualizado: '', mensajes: [] }; convs.push(c); }
    c.mensajes.push({ pregunta, respuesta, fuentes }); c.actualizado = new Date().toISOString();
    return c;
  },
  borrar: async (id) => { const i = convs.findIndex((c) => c.id === id); if (i >= 0) convs.splice(i, 1); },
};
const proveedores = [{ id: 'gemini', nombre: 'Gemini', listo: true, mascara: '…9f2a' }, { id: 'deepseek', nombre: 'DeepSeek', listo: false, mascara: '' }, { id: 'openrouter', nombre: 'OpenRouter', listo: false, mascara: '' }];
// Guardados ficticios: una ficha lista con comando, una con error y una sin abrir.
const enlace = (id, extra) => ({ id, url: 'https://ejemplo.test/' + id + '/una-direccion-muy-larga-sin-espacios-para-probar-el-ancho-de-la-tarjeta', enviado: new Date(ahora - 86400000).toISOString(), nota: '', intentos: 0, visto: false, ...extra });
const listo = (tipo, titulo, repos = []) => ({ estado: 'listo', ficha: { tipo, titulo, queEs: 'Herramienta ficticia para probar la pantalla.', paraQue: 'Comprobar el diseño.', comandos: ['npm install -g paquete-de-prueba-con-un-nombre-bastante-largo'], repos, sinVideo: false } });
const fichas = [enlace('aaaaaaaaaaaa', { nota: 'para el bot', ...listo('repo', 'Proyecto de ejemplo', [{ url: 'https://github.com/a/b', clonar: 'git clone https://github.com/a/b.git' }]) }),
  enlace('bbbbbbbbbbbb', listo('noticia', 'Noticia de ejemplo')), enlace('cccccccccccc', { estado: 'error', motivo: 'La página pide iniciar sesión' }), enlace('dddddddddddd', { estado: 'sin-abrir' })];
const accionesGuardados = [];
const guardados = {
  listar: async () => fichas, contar: async () => 3, procesarPendientes: async () => {},
  marcarVisto: async (id, v) => { accionesGuardados.push('visto ' + v); return true; },
  reintentar: async () => { accionesGuardados.push('reintentar'); return true; },
  abrir: async () => true,
};
const conResumen = contactos[3].jid;
// Un borrador ficticio del agente, para aprobarlo desde el panel.
const conBorrador = contactos[4].jid;
const enviados = [];
let pendientes = [{ id: 'b-1', chat: conBorrador, texto: 'Claro, mañana te lo mando', motivo: 'Pide la cotización', autor: 'agente' }];
const borradores = { pendientes: async () => pendientes, porChat: async (c) => pendientes.find((b) => b.chat === c) ?? null,
  descartar: async (id) => { pendientes = pendientes.filter((b) => b.id !== id); }, descartarDe: async () => {} };
const visiblesAgente = new Set();
const panel = crearPanel({
  reportes: async (formas) => (formas.includes(conResumen) ? [{ id: 'demo', desde: new Date(ahora - 20 * 86400000).toISOString(), hasta: new Date(ahora - 10 * 86400000).toISOString(), creado: new Date(ahora - 86400000).toISOString(), mensajes: 0 }] : []),
  guardados,
  almacen,
  borradores,
  envio: { enviar: async (x) => { enviados.push(x); pendientes = pendientes.filter((b) => b.id !== x.id); return {}; } },
  marcasAgente: { leer: async () => visiblesAgente, marcar: async (c, v) => (v ? visiblesAgente.add(c) : visiblesAgente.delete(c)) },
  ia: { estado: async () => proveedores },
  ordenIA: { guardar: async () => {} },
  claves: {
    guardar: async (id, clave) => { const p = proveedores.find((x) => x.id === id); p.listo = true; p.mascara = `…${clave.slice(-4)}`; },
    quitar: async (id) => { const p = proveedores.find((x) => x.id === id); p.listo = false; p.mascara = ''; },
  },
  conversaciones,
  apodos,
  marcas: { leer: async () => marcados, marcar: async (chat, si) => (si ? marcados.add(chat) : marcados.delete(chat)) },
  preguntar: async ({ pregunta, historial, alAvanzar }) => (pregunta.includes('lenta') && (alAvanzar(3, 'Buscando en los mensajes'), await new Promise((r) => setTimeout(r, 2500))), { respuesta: `Respuesta ${historial.length + 1} a: ${pregunta}.\n\n- **Cotización:** quedó en 500 pesos.\n- **Entrega:** falta confirmar.`, fuentes: [{ nombre: 'Ana Beltrán', fecha: '2026-11-09 09:02', url: '/conversacion?chat=demo' }] }),
  evolution: { listarChats: async () => contactos },
  sincronizacion: { leer: async () => vistaSync },
  uso: { resumen: async () => vistaUso },
  generar: async (a) => {
    llamadasGenerar.push(a);
    await new Promise((r) => setTimeout(r, 1800));
    return reutilizar && !a.regenerar
      ? { id: 'demo', url: '/reportes/demo', reutilizado: true, creado: new Date(Date.now() - 3600000).toISOString(), nuevos: 3 }
      : { id: 'demo', url: '/reportes/demo' };
  },
});
const srv = createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  const u = new URL(req.url, 'http://x');
  const r = await panel({ metodo: req.method, ruta: u.pathname, consulta: u.search.slice(1), cuerpo: b ? JSON.parse(b) : undefined });
  if (r.html) { res.writeHead(r.estado, { 'content-type': 'text/html; charset=utf-8' }); res.end(r.html); return; }
  res.writeHead(r.estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.cuerpo));
}).listen(3120, '127.0.0.1');

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const perfil = await mkdtemp(join(tmpdir(), 'panel-e2e-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${perfil}`,
  '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const ws = new WebSocket(await paginaDeChrome(9333));
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const esperando = new Map();
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && esperando.has(d.id)) { esperando.get(d.id)(d); esperando.delete(d.id); }
});
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; esperando.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const js = async (expression) => (await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

const base = 'http://127.0.0.1:3120/';
async function ir(ruta, { ancho, alto, oscuro, movil }) {
  await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 2, mobile: movil });
  await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: oscuro ? 'dark' : 'light' }] });
  await cmd('Page.navigate', { url: base + ruta });
  await dormir(900);
}
async function foto(nombre) {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(SALIDA, nombre + '.png'), Buffer.from(r.result.data, 'base64'));
}
const cel = { ancho: 390, alto: 844, movil: true };
const mac = { ancho: 1280, alto: 800, movil: false };
const sinDesborde = 'document.documentElement.scrollWidth <= document.documentElement.clientWidth';
const visibles = "document.querySelectorAll('#lista li:not([hidden])').length";
const informe = {};
// Al hacer clic en una opción, nada de lo que ya estaba en pantalla debe moverse ni cambiar de ancho.
const HUELLA = "JSON.stringify(['.det-barra', '#form-resumen .chips', '#generar', '#ver-conversacion', '.resultado'].map((s) => { const e = document.querySelector(s); if (!e) return [s]; const r = e.getBoundingClientRect(); return [s, Math.round(r.left), Math.round(r.top), Math.round(r.width)]; })) + '|' + Math.round(document.scrollingElement.scrollTop)";
const brincos = [];
async function bloqueBrincos(donde, conVista) {
  const clic = (sel) => () => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const pasos = [
    ['ayer', clic('label[for=p-ayer]')], ['7 días', clic('label[for="p-7dias"]')], ['rango', clic('label[for=p-rango]')],
    ['hoy', clic('label[for=p-hoy]')], ['rango otra vez', clic('label[for=p-rango]')], ['hoy otra vez', clic('label[for=p-hoy]')],
    ['marca', clic('[data-incluir]')], ['desmarca', clic('[data-incluir]')],
    ['generar', clic('#generar'), 350], ['generar listo', async () => {}, 2400],
    ...(conVista ? [['ver conversación', clic('#ver-conversacion'), 500]] : []),
  ];
  for (const [nombre, accion, espera = 350] of pasos) {
    const antes = await js(HUELLA);
    await accion(); await dormir(espera);
    const despues = await js(HUELLA);
    if (antes !== despues) brincos.push(`${donde}: ${nombre}\n  antes   ${antes}\n  despues ${despues}`);
  }
}
const chatPersona = 'chat?chat=' + encodeURIComponent(contactos[1].jid);
const chatReciente = 'chat?chat=' + encodeURIComponent(contactos[0].jid);

await ir('', { ...cel, oscuro: false });
await foto('01-movil-lista-claro');
informe.sinDesbordeHorizontal390 = await js(sinDesborde);

if (vacio) {
  informe.explicaVacio = await js("document.body.textContent.includes('Todavía no hay mensajes guardados')");
  informe.sinLista = await js("!document.querySelector('#lista')");
  await ir('', { ...mac, oscuro: false });
  await foto('08-escritorio-vacio');
} else {
  informe.visiblesSinEscribir = await js(visibles);
  await js("document.querySelector('#f-grupos').click()"); await dormir(250);
  await foto('02-movil-solo-grupos');
  informe.visiblesGrupos = await js(visibles);
  informe.soloGrupos = await js("[...document.querySelectorAll('#lista li:not([hidden])')].every((l) => l.dataset.tipo === 'grupo')");
  await js("document.querySelector('#f-todos').click()"); await dormir(250);
  await js("document.querySelector('#mas').click()"); await dormir(250);
  informe.visiblesTrasMostrarMas = await js(visibles);
  await js("const i=document.querySelector('#buscar');i.value='ana';i.dispatchEvent(new Event('input'))"); await dormir(250);
  await foto('03-movil-busqueda');
  informe.coincidenciasAna = await js(visibles);
  informe.todosLosEnlacesVanAUnChat = await js("[...document.querySelectorAll('#lista a')].every((a) => a.getAttribute('href').startsWith('/chat?chat='))");

  await ir('', { ...cel, oscuro: true });
  await foto('04-movil-lista-oscuro');
  await ir(chatPersona, { ...cel, oscuro: false });
  await foto('05-movil-chat');
  informe.sugiereUltimoDia = await js("!!document.querySelector('[data-dia]')");
  await js("document.querySelector('[data-dia]').click()"); await dormir(200);
  informe.rangoTrasSugerencia = await js("!document.querySelector('#rango').hidden && document.querySelector('#desde').value === document.querySelector('[data-dia]').dataset.dia");
  await foto('06-movil-chat-rango');
  informe.fechasDentroDeLaFicha = await js("[...document.querySelectorAll('#rango input')].every((i) => i.getBoundingClientRect().right <= document.querySelector('#form-resumen').getBoundingClientRect().right)");
  await js("document.querySelector('#generar').click()"); await dormir(350);
  informe.botonDuranteCarga = await js("document.querySelector('#generar').disabled");
  await dormir(2200);
  await foto('07-movil-resultado');
  informe.enlaceReporte = await js("document.querySelector('#estado a')?.getAttribute('href')");
  await ir(chatReciente, { ...cel, oscuro: false });
  informe.sinSugerenciaSiHayHoy = await js("!document.querySelector('[data-dia]')");
  await ir(chatPersona, { ...cel, oscuro: true });
  await foto('09-movil-chat-oscuro');
  await ir(chatPersona, { ...cel, oscuro: false });
  await bloqueBrincos('móvil', false);
  await ir(chatPersona, { ...mac, oscuro: false });
  await bloqueBrincos('escritorio', true);
  // Elegir un chat desde Preguntar o Ajustes: el formulario debe quedar vivo (no enviarse como página normal).
  for (const [pantalla, clave] of [['preguntar', 'desdePreguntarFunciona'], ['ajustes', 'desdeAjustesFunciona']]) {
    await ir(pantalla, { ...mac, oscuro: false });
    await js("document.querySelector('#lista a').click()"); await dormir(1500);
    informe[clave] = await js("(() => { const f = document.querySelector('#form-resumen'); if (!f) return false; const e = new Event('submit', { cancelable: true, bubbles: true }); f.dispatchEvent(e); return e.defaultPrevented && !!f.dataset.chat && f.elements.desde.value !== ''; })()");
  }
  await ir('', { ...mac, oscuro: false });
  await foto('08-escritorio-lista-claro');
  await ir(chatPersona, { ...mac, oscuro: true });
  await foto('10-escritorio-chat-oscuro');
  // Escritorio: lista a la izquierda y detalle a la derecha, a la vez.
  informe.dosPanelesEnEscritorio = await js("(() => { const l = document.querySelector('.lateral').getBoundingClientRect(); const d = document.querySelector('.detalle').getBoundingClientRect(); return l.width > 280 && d.left >= l.right - 1 && d.width > 500; })()");
  informe.chatActivoMarcado = await js("document.querySelectorAll('.fila[aria-current=\"page\"]').length === 1");
  informe.sinScrollDePaginaEnEscritorio = await js("document.documentElement.scrollHeight <= document.documentElement.clientHeight");
  await js("document.querySelector('#generar').click()"); await dormir(2600);
  informe.resumenSeAbreALaDerecha = await js("document.querySelector('#vista') && !document.querySelector('#vista').hidden && document.querySelector('#marco').getAttribute('src') === '/reportes/demo'");
  informe.listaSigueVisible = await js("document.querySelector('.lateral').getBoundingClientRect().width > 280");
  await foto('11-escritorio-resumen-derecha');
  // Pedir otra vez el mismo resumen: se abre el que ya existe, se avisa y solo "Volver a generar" gasta de nuevo.
  reutilizar = true;
  await js("document.querySelector('#generar').click()"); await dormir(2600);
  informe.avisaResumenExistente = await js("(() => { const t = document.querySelector('#estado').textContent; return t.includes('Ya tenías este resumen') && t.includes('3 mensajes nuevos') && t.includes('sin gastar'); })()");
  informe.reutilizadoNoPidioRegenerar = llamadasGenerar.at(-1).regenerar === false;
  informe.resumenExistenteSeAbre = await js("document.querySelector('#marco').getAttribute('src') === '/reportes/demo' && !document.querySelector('#vista').hidden");
  await foto('13-escritorio-resumen-existente');
  await js("document.querySelector('#estado button.regenerar').click()"); await dormir(2600);
  informe.volverAGenerarPideRegenerar = llamadasGenerar.at(-1).regenerar === true;
  informe.sinAvisoTrasRegenerar = await js("!document.querySelector('#estado button.regenerar')");
  reutilizar = false;
  // Cambiar de chat en escritorio no recarga la página: la lista y su scroll siguen, solo cambia el detalle.
  const otroJid = contactos[0].jid;
  await js("window.__marca = 'viva'; const l = document.querySelector('.lat-lista'); l.dataset.marca = 'viva'; l.scrollTop = 200;");
  const scrollAntes = await js("document.querySelector('.lat-lista').scrollTop");
  const nombreAntes = await js("document.querySelector('.det-barra h1').textContent");
  await js(`[...document.querySelectorAll('#lista a')].find((a) => a.getAttribute('href') === '/chat?chat=' + encodeURIComponent(${JSON.stringify(otroJid)})).click()`); await dormir(900);
  informe.cambioSinRecargar = await js(`window.__marca === 'viva' && document.querySelector('.lat-lista').dataset.marca === 'viva' && document.querySelector('.lat-lista').scrollTop === ${scrollAntes}`);
  informe.cambioActualizaDetalle = await js(`document.querySelector('.det-barra h1').textContent !== ${JSON.stringify(nombreAntes)} && location.search === '?chat=' + encodeURIComponent(${JSON.stringify(otroJid)}) && document.querySelectorAll('.fila[aria-current="page"]').length === 1 && document.querySelector('.fila[aria-current="page"]').getAttribute('href') === '/chat?chat=' + encodeURIComponent(${JSON.stringify(otroJid)})`);
  await js("document.querySelector('#generar').click()"); await dormir(2600);
  informe.cambioFuncionaGenerar = await js(`document.querySelector('#form-resumen').dataset.chat === ${JSON.stringify(otroJid)} && document.querySelector('#marco').getAttribute('src') === '/reportes/demo'`);
  await js('history.back()'); await dormir(900);
  informe.atrasVuelve = await js(`window.__marca === 'viva' && document.querySelector('.det-barra h1').textContent === ${JSON.stringify(nombreAntes)} && document.querySelectorAll('.fila[aria-current="page"]').length === 1`);
  await ir('', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  informe.sinDesbordeHorizontal320 = await js(sinDesborde);
  await dormir(500);
  // La lista queda limpia: gasto y proveedores viven en Ajustes, y la sincronización terminada no ocupa lugar.
  informe.listaLimpia = await js("!document.querySelector('#uso') && !document.querySelector('#ia') && !!document.querySelector('a[href=\"/ajustes\"][aria-label=\"Ajustes\"]') && document.querySelectorAll('.lateral a.boton').length === 2 && document.querySelectorAll('.lateral button:not(#mas)').length === 0");
  await ir('ajustes', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.usoVisible = await js("(() => { const c = document.querySelector('#uso'); return !c.hidden && c.querySelector('.uso-titulo').textContent === 'IA este mes · US$ 1.23' && c.querySelectorAll('li').length === 3 && c.querySelector('li').textContent.includes('Transcripciones'); })()");
  informe.usoSinDesborde320 = await js(sinDesborde);
  const usoVe = "(() => document.querySelector('#uso li').checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }))()";
  const usoAbierto = await js("document.querySelector('#uso details').open") && await js(usoVe);
  await foto('12-movil-ajustes');
  await js("document.querySelector('#uso summary').click()");
  await dormir(100);
  informe.usoPlegable = usoAbierto && !(await js(usoVe)) && await js("document.querySelector('#uso .uso-hoy').textContent === 'Hoy US$ 0.12'");
  await js("document.querySelector('#uso summary').click()");
  informe.sincronizacionAvanza = await js("(() => { const c = document.querySelector('#sync'); return !c.hidden && c.querySelector('#sync-titulo').textContent === 'Sincronizando el historial · 64 %' && c.querySelector('#sync-detalle').textContent.startsWith('Faltan unos 3 min') && document.querySelector('#sync-barra').value === 64; })()");
  vistaSync = { estado: 'fallo', progreso: 40, faltanMin: null, guardados: 800, recibidos: 900, hace: 120, error: 'No se pudieron guardar los mensajes de un lote del historial' };
  await ir('', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.sincronizacionFalla = await js("(() => { const c = document.querySelector('#sync'); return !c.hidden && c.classList.contains('error') && c.querySelector('#sync-titulo').textContent === 'La sincronización falló' && c.querySelector('#sync-detalle').textContent.includes('No se pudieron guardar') && document.querySelector('#sync-barra').hidden; })()");
  informe.sincronizacionFallaSinDesborde320 = await js(sinDesborde);
  vistaSync = { estado: 'terminado', progreso: 100, faltanMin: null, guardados: 800, recibidos: 800, hace: 7200, error: null };
  await ir('', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.terminadaOcultaEnLista = await js("document.querySelector('#sync').hidden");
  await ir('ajustes', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.terminadaSeVeEnAjustes = await js("!document.querySelector('#sync').hidden && document.querySelector('#sync-titulo').textContent === 'Sincronización terminada'");
  vistaSync = { estado: 'sin-datos', progreso: null, faltanMin: null, guardados: 0, recibidos: 0, hace: 0, error: null };
  await ir('', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.sincronizacionOcultaSinDatos = await js("document.querySelector('#sync').hidden");
  // Las claves de IA se ponen en el panel; la clave completa nunca vuelve a la página.
  await ir('ajustes', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.iaFilasConCampo = await js("document.querySelectorAll('#ia li').length === 3 && document.querySelectorAll('#ia input[type=password]').length === 3 && document.querySelector('#ia li').textContent.includes('…9f2a')");
  await js("const f = document.querySelector('#ia li:nth-child(2) form'); f.querySelector('input').value = 'sk-prueba-1234567890wxyz'; f.querySelector('button[type=submit]').click()"); await dormir(500);
  informe.iaGuardaClave = await js("(() => { const li = document.querySelector('#ia li:nth-child(2)'); return li.textContent.includes('…wxyz') && li.querySelector('input').value === '' && !document.documentElement.outerHTML.includes('1234567890wxyz') && document.querySelector('#ia details').open; })()");
  informe.iaSinDesborde320 = await js(sinDesborde);
  await foto('16-movil-claves');
  await js("document.querySelector('#ia li:nth-child(2) button.quitar').click()"); await dormir(500);
  informe.iaQuitaClave = await js("document.querySelector('#ia li:nth-child(2)').textContent.includes('Sin clave')");
  await ir(chatPersona, { ...cel, oscuro: false, ancho: 320, alto: 640 });
  informe.chatSinDesborde320 = await js(sinDesborde);
  informe.chipsUnaLinea320 = await js("(() => { const t = [...document.querySelectorAll('#form-resumen .chip')].map((c) => Math.round(c.getBoundingClientRect().top)); return new Set(t).size === 1; })()");
  await js("document.querySelector('[data-incluir]').click()"); await dormir(400);
  informe.marcaGuardada = marcados.size === 1;
  await foto('13-movil-marca');
  informe.nombreLegibleConMarca = await js("document.querySelector('.det-barra h1').getBoundingClientRect().width > 150");
  await ir('preguntar', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  const preguntarUna = async (texto) => { await js(`document.querySelector('#pregunta').value = ${JSON.stringify(texto)}; document.querySelector('#form-preguntar button').click()`); await dormir(500); };
  await preguntarUna('¿en cuánto quedó la cotización?');
  await preguntarUna('¿y para cuándo?');
  informe.repregunta = await js("document.querySelectorAll('#charla > li').length === 4 && document.querySelector('#charla > li:last-child p').textContent.startsWith('Respuesta 2') && document.querySelector('#charla details.fuentes a').getAttribute('href').startsWith('/conversacion?')");
  informe.formatoRico = await js("(() => { const r = document.querySelector('#charla > li:last-child'); return r.querySelectorAll('strong').length === 2 && r.querySelectorAll('ul.lista li').length === 2 && !r.textContent.includes('**') && !r.textContent.includes('- ') && r.querySelector('details.fuentes') && !r.querySelector('details.fuentes').open; })()");
  informe.preguntarSinDesborde320 = await js(sinDesborde);
  // Las conversaciones se guardan: al volver se recupera la última, se puede empezar otra y abrir o borrar las anteriores.
  const n = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  await ir('preguntar', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(600);
  informe.conversacionRestaurada = await n('#charla > li') === 4 && await js("document.querySelector('#charla > li:last-child p').textContent.startsWith('Respuesta 2')");
  await js("document.querySelector('#nueva-conversacion').click()"); await dormir(300);
  informe.nuevaConversacionLimpia = await n('#charla > li') === 0 && await js("!location.search.includes('c=')");
  await preguntarUna('otra cosa distinta');
  await js("document.querySelector('.anteriores summary').click()"); await dormir(500);
  informe.listaAnteriores = await n('#anteriores-lista li') === 2 && await js("document.querySelector('#anteriores-lista li').textContent.includes('otra cosa distinta')");
  await foto('17-movil-anteriores');
  await js("document.querySelectorAll('#anteriores-lista li .abrir')[1].click()"); await dormir(500);
  informe.abreAnterior = await n('#charla > li') === 4 && await js("location.search.startsWith('?c=')");
  await js("document.querySelector('.anteriores summary').click()"); await dormir(300);
  await js("document.querySelectorAll('#anteriores-lista li .borrar')[0].click()"); await dormir(150);
  informe.borrarPideConfirmar = await js("document.querySelectorAll('#anteriores-lista li .borrar')[0].textContent === 'Confirmar'") && await n('#anteriores-lista li') === 2;
  await js("document.querySelectorAll('#anteriores-lista li .borrar')[0].click()"); await dormir(500);
  informe.borrarQuitaLaConversacion = await n('#anteriores-lista li') === 1;
  informe.anterioresSinDesborde320 = await js(sinDesborde);
  informe.preguntarLlenaLaPantalla = await js("Math.abs(document.querySelector('#form-preguntar').getBoundingClientRect().bottom - innerHeight) < 2");
  await foto('14-movil-preguntar');
  await ir('preguntar', { ancho: 1280, alto: 800, movil: false, oscuro: true });
  await preguntarUna('¿en cuánto quedó la cotización?');
  await foto('15-escritorio-preguntar');
  // Mientras responde se ve el avance: barra, paso actual y tiempo.
  await ir('preguntar?nueva', { ...cel, oscuro: false, ancho: 390, alto: 844 });
  await dormir(400);
  await js("document.querySelector('#pregunta').value = 'una pregunta lenta'; document.querySelector('#form-preguntar button').click()");
  await dormir(1700);
  informe.avanceVisible = await js("document.querySelector('.prog-pasos li.activo')?.textContent === 'Buscar en mensajes' && Number(document.querySelector('.prog-barra').getAttribute('aria-valuenow')) > 20 && /Paso 3 de 4 · \\d+ s/.test(document.querySelector('.prog-meta').textContent)");
  await foto('19-movil-avance');
  await dormir(1800);
  informe.avanceSeReemplaza = await n('.progreso') === 0 && await js("document.querySelector('#charla > li.suya p').textContent.startsWith('Respuesta')");
  // Pantalla «Nombres»: se escribe el nombre propio y queda guardado; cabe en 320 px.
  await ir('nombres', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await dormir(500);
  informe.nombresListaPersonas = await n('.nombre-fila') > 0 && await js("![...document.querySelectorAll('.nombre-fila')].some((f) => /grupo/i.test(f.textContent) && f.querySelector('.avatar svg'))");
  await js("const i = document.querySelector('.nombre-fila input'); i.value = 'Nombre de prueba'; i.form.querySelector('button').click()"); await dormir(600);
  informe.nombresGuarda = await js("document.querySelector('.nombre-fila [role=status]').textContent === 'Guardado' && document.querySelector('.nombre-fila strong').textContent === 'Nombre de prueba'") && propios.size === 1;
  informe.nombresSinDesborde320 = await js(sinDesborde);

  const tarjetas = "document.querySelectorAll('.g-tarjeta:not([hidden])').length";
  await ir('guardados', { ...cel, oscuro: false });
  await foto('16-movil-guardados');
  informe.guardadosMuestraFichas = await js(tarjetas) === 4;
  await js("document.querySelector('label[for=g-t-noticia]').click()"); await dormir(200);
  informe.guardadosFiltraTipo = await js(tarjetas) === 1;
  await js("document.querySelector('label[for=g-t-todos]').click(); const b = document.querySelector('#g-buscar'); b.value = 'proyecto'; b.dispatchEvent(new Event('input'))"); await dormir(200);
  informe.guardadosBusca = await js(tarjetas) === 1;
  await js("const c = document.querySelector('#g-buscar'); c.value = ''; c.dispatchEvent(new Event('input')); document.querySelector('[data-accion=visto]').click()"); await dormir(400);
  await js("document.querySelector('#g-sin-ver').click()"); await dormir(200);
  informe.guardadosYaLoVi = await js(tarjetas) === 3 && accionesGuardados.includes('visto true');
  await js("document.querySelector('[data-accion=reintentar]').click()"); await dormir(400);
  informe.guardadosReintenta = await js("document.querySelector('#g-cccccccccccc [role=status]').textContent.startsWith('En cola')");
  await ir('guardados', { ancho: 320, alto: 700, movil: true, oscuro: true });
  await foto('17-movil-guardados-oscuro-320');
  informe.guardadosSinDesborde320 = await js(sinDesborde);
  await ir('guardados', { ...mac, oscuro: false });
  await foto('18-escritorio-guardados');
  informe.guardadosLlegaAlFinal = await js("(() => { const u = document.querySelector('.g-tarjeta:last-child'); u.scrollIntoView(); const r = u.getBoundingClientRect(); return r.bottom <= innerHeight + 1; })()");
  await foto('18-movil-nombres');

  // Un chat con un resumen guardado: se ve en la lista, abre sin pedir nada y trae puesto su periodo.
  const antesDeAbrir = llamadasGenerar.length;
  const rutaResumen = `chat?chat=${encodeURIComponent(conResumen)}`;
  await ir(rutaResumen, { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await foto('22-movil-resumenes');
  informe.periodoRecordado = await js("document.querySelector('#p-rango').checked && document.querySelector('#desde').value < document.querySelector('#hasta').value");
  informe.resumenesSinDesborde320 = await js(sinDesborde);
  await ir(rutaResumen, { ...mac, oscuro: false });
  await js("document.querySelector('a[data-reporte]').click()"); await dormir(500);
  informe.resumenGuardadoAbre = await js("document.querySelector('#marco').getAttribute('src') === '/reportes/demo'") && llamadasGenerar.length === antesDeAbrir;
  await foto('23-escritorio-resumenes');

  // Ocultar y eliminar un chat desde su pantalla, y recuperarlo.
  const aQuitar = contactos[2].jid;
  const enLista = () => js(`[...document.querySelectorAll('#lista a')].some((a) => a.getAttribute('href') === '/chat?chat=' + encodeURIComponent(${JSON.stringify(aQuitar)}))`);
  const pulsarQuitar = async (accion) => {
    await ir(`chat?chat=${encodeURIComponent(aQuitar)}`, { ...cel, oscuro: false, ancho: 320, alto: 640 });
    await js("document.querySelector('.quitar summary').click()"); await dormir(200);
    await foto('20-movil-quitar');
    informe.quitarSinDesborde320 = await js(sinDesborde);
    await js(`document.querySelector('[data-fuera=${accion}]').click()`); await dormir(900);
  };
  await pulsarQuitar('ocultar');
  informe.ocultarLoSaca = quitados.get(aQuitar)?.estado === 'oculto' && !(await enLista());
  await ir('ocultos', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await foto('21-movil-ocultos');
  informe.ocultosSinDesborde320 = await js(sinDesborde);
  await js("document.querySelector('[data-fuera=volver]').click()"); await dormir(900);
  informe.volverLoDevuelve = !quitados.has(aQuitar) && await enLista();
  await pulsarQuitar('eliminar');
  informe.eliminarLoSaca = quitados.get(aQuitar)?.estado === 'eliminado' && !(await enLista());

  // Aprobar el borrador del agente y contestar a mano.
  await ir('borradores', { ...cel, oscuro: false, ancho: 320, alto: 640 });
  await foto('24-movil-borradores');
  informe.borradoresSinDesborde320 = await js(sinDesborde);
  await js("document.querySelector('.form-responder textarea').value = 'va, mañana'; document.querySelector('.form-responder [type=submit]').click()"); await dormir(600);
  informe.borradorSeEnviaEditado = enviados.length === 1 && enviados[0].id === 'b-1' && enviados[0].texto === 'va, mañana';
  await ir(`chat?chat=${encodeURIComponent(conBorrador)}`, { ...mac, oscuro: false });
  await js("document.querySelector('[data-agente]').click()"); await dormir(400);
  informe.agenteSeMarca = visiblesAgente.has(conBorrador);
  await js("document.querySelector('.responder summary').click(); document.querySelector('.form-responder textarea').value = 'contesto yo'; document.querySelector('.form-responder [type=submit]').click()"); await dormir(600);
  informe.respuestaAMano = enviados.length === 2 && enviados[1].chat === conBorrador && enviados[1].texto === 'contesto yo';
  await foto('25-escritorio-responder');
  // Desde la portada el chat se abre sin recargar: enviar tiene que seguir funcionando y lo escrito no se pierde.
  await ir('', { ...mac, oscuro: false });
  const abrir = async (jid) => { await js(`document.querySelector('a.fila[href="/chat?chat=' + encodeURIComponent(${JSON.stringify(jid)}) + '"]').click()`); await dormir(700); };
  await abrir(conBorrador);
  await js("document.querySelector('.responder summary').click(); const t = document.querySelector('.form-responder textarea'); t.value = 'a medias'; t.dispatchEvent(new Event('input', { bubbles: true }))");
  await abrir(contactos[5].jid);
  await abrir(conBorrador);
  informe.loEscritoNoSePierde = await js("document.querySelector('.form-responder textarea').value === 'a medias'");
  await js("document.querySelector('.form-responder [type=submit]').click()"); await dormir(600);
  informe.enviaDesdeLaPortada = enviados.length === 3 && enviados[2].texto === 'a medias' && await js("!location.search.includes('texto=')");
}

chrome.kill(); srv.close();
const esperado = vacio
  ? { sinDesbordeHorizontal390: true, explicaVacio: true, sinLista: true }
  : { sinDesbordeHorizontal390: true, sinDesbordeHorizontal320: true, chatSinDesborde320: true, visiblesSinEscribir: 40,
      visiblesGrupos: 3, soloGrupos: true, visiblesTrasMostrarMas: 64, coincidenciasAna: 40, todosLosEnlacesVanAUnChat: true,
      sugiereUltimoDia: true, fechasDentroDeLaFicha: true, rangoTrasSugerencia: true, botonDuranteCarga: true, enlaceReporte: '/reportes/demo', avisaResumenExistente: true, reutilizadoNoPidioRegenerar: true, resumenExistenteSeAbre: true, volverAGenerarPideRegenerar: true, sinAvisoTrasRegenerar: true,
      sinSugerenciaSiHayHoy: true, cambioSinRecargar: true, cambioActualizaDetalle: true, cambioFuncionaGenerar: true, atrasVuelve: true, dosPanelesEnEscritorio: true, chatActivoMarcado: true,
      sinScrollDePaginaEnEscritorio: true, resumenSeAbreALaDerecha: true, listaSigueVisible: true,
      sincronizacionAvanza: true, sincronizacionFalla: true, sincronizacionFallaSinDesborde320: true, sincronizacionOcultaSinDatos: true, usoVisible: true, usoPlegable: true, usoSinDesborde320: true,
      marcaGuardada: true, repregunta: true, formatoRico: true, preguntarSinDesborde320: true,
      desdePreguntarFunciona: true, desdeAjustesFunciona: true, conversacionRestaurada: true, nuevaConversacionLimpia: true, listaAnteriores: true, abreAnterior: true, borrarPideConfirmar: true, borrarQuitaLaConversacion: true, anterioresSinDesborde320: true, nombresListaPersonas: true, nombresGuarda: true, nombresSinDesborde320: true, avanceVisible: true, avanceSeReemplaza: true, sinBrincos: true, chipsUnaLinea320: true, listaLimpia: true, terminadaOcultaEnLista: true, terminadaSeVeEnAjustes: true, nombreLegibleConMarca: true, iaFilasConCampo: true, iaGuardaClave: true, iaSinDesborde320: true, iaQuitaClave: true, preguntarLlenaLaPantalla: true, guardadosMuestraFichas: true, guardadosFiltraTipo: true, guardadosBusca: true, guardadosYaLoVi: true, guardadosReintenta: true, guardadosSinDesborde320: true, guardadosLlegaAlFinal: true, quitarSinDesborde320: true, ocultarLoSaca: true, ocultosSinDesborde320: true, volverLoDevuelve: true, eliminarLoSaca: true, periodoRecordado: true, resumenesSinDesborde320: true, resumenGuardadoAbre: true, borradoresSinDesborde320: true, borradorSeEnviaEditado: true, agenteSeMarca: true, respuestaAMano: true, loEscritoNoSePierde: true, enviaDesdeLaPortada: true };
informe.sinBrincos = brincos.length === 0;
if (brincos.length) console.log(brincos.join('\n'));
const fallos = Object.entries(esperado).filter(([k, v]) => informe[k] !== v);
console.log(JSON.stringify(informe, null, 1));
if (fallos.length) {
  console.error('FALLÓ: ' + fallos.map(([k, v]) => `${k} esperado ${JSON.stringify(v)}, obtuvo ${JSON.stringify(informe[k])}`).join('; '));
  process.exit(1);
}
console.log(`OK: ${Object.keys(esperado).length} comprobaciones. Capturas en ${SALIDA}`);
process.exit(0);
