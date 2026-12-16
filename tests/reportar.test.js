import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generarReporte, progresoReporte } from '../src/reportar.js';
import { Almacen } from '../src/almacen.js';

const CHAT = 'a@g.us';

function fakeFetch({ fallarAudio = false } = {}) {
  const fn = async (url, opts) => {
    fn.llamadas.push(opts.body);
    const esAudio = opts.body.includes('audio/ogg');
    if (esAudio && fallarAudio) return { ok: false, status: 500, text: async () => 'e', json: async () => ({}) };
    const texto = esAudio ? 'transcripcion' : '## Trabajo\n- resumen listo';
    return { ok: true, status: 200, text: async () => '', json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }) };
  };
  fn.llamadas = [];
  return fn;
}

async function montar(vigilado) {
  const base = await mkdtemp(join(tmpdir(), 'rep-'));
  const vigilados = { esVigilado: async (j) => vigilado && j === CHAT };
  const almacen = new Almacen({ dir: join(base, 'datos'), vigilados: { esVigilado: async () => true } });
  return { base, vigilados, almacen };
}

test('chat no vigilado: rechaza sin leer ni llamar a Gemini', async () => {
  const { base, vigilados, almacen } = await montar(false);
  let leyo = false;
  almacen.leer = async () => { leyo = true; return []; };
  const fetchFn = fakeFetch();
  await assert.rejects(
    () => generarReporte({ chat: CHAT, almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r') }),
    /chat no vigilado/,
  );
  assert.equal(leyo, false);
  assert.equal(fetchFn.llamadas.length, 0);
});

test('un audio que falla no impide el reporte y dice "no se pudo procesar"', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: '1', chat: CHAT, tipo: 'audio', texto: '', mediaId: 'M1', mimetype: 'audio/ogg', fecha: '2026-11-09T10:00:00Z', propio: false });
  await almacen.guardarMedio({ chat: CHAT, mediaId: 'M1', mimetype: 'audio/ogg', buffer: Buffer.from('x') });
  const fetchFn = fakeFetch({ fallarAudio: true });
  const { id, url } = await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  assert.ok(url.startsWith('/reportes/'));
  assert.equal(url, `/reportes/${id}`);
  assert.ok(fetchFn.llamadas.some((b) => b.includes('no se pudo procesar')));
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.ok(html.includes('resumen listo'));
});

test('el reporte lleva el nombre del chat y la cantidad de mensajes', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: '1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  await almacen.guardar({ id: '2', chat: CHAT, tipo: 'texto', texto: 'qué tal', fecha: '2026-11-09T10:05:00Z', propio: true });
  const fetchFn = fakeFetch();
  const { id } = await generarReporte({
    chat: CHAT, nombre: 'Bodega Norte', desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.match(html, /<h1>Bodega Norte<\/h1>/);
  assert.match(html, /2 mensajes/);
  assert.match(html, /Desarrollado por JP/);
});

test('sin mensajes en el periodo el reporte dice de qué fechas sí hay y no llama a Gemini', async () => {
  const { base, almacen } = await montar(true);
  await almacen.guardar({ id: 'v1', chat: CHAT, tipo: 'texto', texto: 'viejo', fecha: new Date(2026, 6, 29, 10).toISOString(), propio: false });
  await almacen.guardar({ id: 'v2', chat: CHAT, tipo: 'texto', texto: 'último', fecha: new Date(2026, 9, 5, 10).toISOString(), propio: false });
  const vigilados = { esVigilado: async () => true };
  const fetchFn = fakeFetch();
  const { id } = await generarReporte({
    chat: CHAT, nombre: 'Bodega Norte', desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  assert.equal(fetchFn.llamadas.length, 0);
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.match(html, /Este chat tiene mensajes guardados del 29 de julio al 5 de octubre de 2026/);
});

test('un audio del historial no se transcribe ni se pide a Evolution', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'h1', chat: CHAT, tipo: 'audio', texto: null, mediaId: 'MH', mimetype: 'audio/ogg', fecha: '2026-11-09T10:00:00Z', propio: false, sinMedio: true });
  await almacen.guardar({ id: 'h2', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:01:00Z', propio: false });
  const fetchFn = fakeFetch();
  let descargas = 0;
  const evolution = { descargarMedia: async () => { descargas++; throw new Error('no está en la base'); } };
  const { id } = await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, evolution, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  assert.equal(descargas, 0);
  assert.equal(fetchFn.llamadas.filter((b) => b.includes('audio/ogg')).length, 0, 'no se manda ningún audio a Gemini');
  assert.ok(fetchFn.llamadas.some((b) => b.includes('[audio del historial: no disponible]')));
  await readFile(join(base, 'r', `${id}.html`), 'utf8');
});

test('el reporte generado enlaza a la conversación del mismo chat y periodo', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: '1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  const { id } = await generarReporte({
    chat: CHAT, nombre: 'X', desde: '2026-11-09T00:00:00.000Z', hasta: '2026-11-10T00:00:00.000Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn: fakeFetch() }, dirReportes: join(base, 'r'),
  });
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  const enlace = html.match(/<a class="pestana" href="([^"]+)"/)[1].replace(/&amp;/g, '&');
  const q = new URL(enlace, 'http://x');
  assert.equal(q.pathname, '/conversacion');
  assert.equal(q.searchParams.get('chat'), CHAT);
  assert.equal(q.searchParams.get('desde'), '2026-11-09T00:00:00.000Z');
  assert.equal(q.searchParams.get('hasta'), '2026-11-10T00:00:00.000Z');
});

test('el enlace a la conversación lleva el id del propio reporte, para poder volver a él', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: '1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  const { id } = await generarReporte({
    chat: CHAT, nombre: 'X', desde: '2026-11-09T00:00:00.000Z', hasta: '2026-11-10T00:00:00.000Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn: fakeFetch() }, dirReportes: join(base, 'r'),
  });
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  const enlace = html.match(/<a class="pestana" href="([^"]+)"/)[1].replace(/&amp;/g, '&');
  assert.equal(new URL(enlace, 'http://x').searchParams.get('reporte'), id);
});

test('un audio del historial que ya se recuperó sí se transcribe en el resumen', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'h1', chat: CHAT, tipo: 'audio', texto: null, mediaId: 'MH', mimetype: 'audio/ogg', fecha: '2026-11-09T10:00:00Z', propio: false, sinMedio: true });
  await almacen.guardarMedio({ chat: CHAT, mediaId: 'MH', mimetype: 'audio/ogg', buffer: Buffer.from('ogg-recuperado') });
  const fetchFn = fakeFetch();
  await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  assert.equal(fetchFn.llamadas.filter((b) => b.includes('audio/ogg')).length, 1, 'el audio recuperado se manda a transcribir');
  assert.ok(fetchFn.llamadas.some((b) => b.includes('transcripcion') && !b.includes('anterior a la vigilancia')));
});

test('si Gemini devuelve el resumen estructurado, el reporte lo muestra como lista de tareas y columnas', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'e1', chat: CHAT, tipo: 'texto', texto: 'ocupo 50 copias', fecha: '2026-11-09T10:00:00Z', propio: false });
  const datos = { tareas: [{ tarea: 'Entregar 50 copias', quien: 'Ana', cuando: '[2026-11-09 10:00]' }], temas: [{ titulo: 'Imprenta', detalle: 'Se pidió una cotización.' }], personal: [] };
  const fetchFn = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(datos) }] } }] }), { status: 200 });
  const { id } = await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.match(html, /<ul class="tareas">/);
  assert.match(html, /Entregar 50 copias/);
  assert.match(html, /<strong>Imprenta<\/strong>/);
});

// ---------- medios del historial: se cargan solos al resumir, con tope ----------

async function conHistorial(cuantos, { sinDatos = 0 } = {}) {
  const e = await montar(true);
  for (let i = 1; i <= cuantos + sinDatos; i++) {
    await e.almacen.guardar({
      id: `h${i}`, chat: CHAT, tipo: 'audio', texto: '', mediaId: `H${i}`, mimetype: 'audio/ogg', sinMedio: true,
      ...(i <= cuantos ? { medio: { directPath: '/x' } } : {}),
      fecha: new Date(Date.UTC(2026, 10, 9, 10, i)).toISOString(), propio: false,
    });
  }
  const pedidos = [];
  e.recuperar = async ({ cuerpo }) => {
    pedidos.push(cuerpo.id);
    await e.almacen.guardarMedio({ chat: CHAT, mediaId: cuerpo.id.toUpperCase(), mimetype: 'audio/ogg', buffer: Buffer.from('x') });
    return { estado: 200, cuerpo: { ok: true } };
  };
  e.pedidos = pedidos;
  return e;
}
const periodo = { desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z' };
async function generar(e, extra = {}) {
  const fetchFn = fakeFetch();
  const { id } = await generarReporte({
    chat: CHAT, ...periodo, almacen: e.almacen, vigilados: e.vigilados, medios: { apiKey: 'k', fetchFn },
    dirReportes: join(e.base, 'r'), recuperar: e.recuperar, ...extra,
  });
  return { fetchFn, html: await readFile(join(e.base, 'r', `${id}.html`), 'utf8') };
}

test('al resumir, los audios del historial se cargan de WhatsApp y se transcriben', async () => {
  const e = await conHistorial(3);
  const { fetchFn, html } = await generar(e);
  assert.deepEqual(e.pedidos.sort(), ['h1', 'h2', 'h3']);
  assert.equal(fetchFn.llamadas.filter((b) => b.includes('audio/ogg')).length, 3, 'cada audio recuperado se transcribe');
  assert.doesNotMatch(html, /no se incluyen en el resumen/);
});

test('se cargan como mucho 30, los más recientes, y el reporte dice cuántos quedaron fuera', async () => {
  const e = await conHistorial(35);
  const { html } = await generar(e);
  assert.equal(e.pedidos.length, 30);
  assert.ok(e.pedidos.includes('h35') && !e.pedidos.includes('h5'), 'primero los más recientes');
  assert.match(html, /5 audios o imágenes del historial no se incluyen en el resumen/);
});

test('el tope y el tiempo máximo se pueden ajustar; sin tiempo no se pide nada', async () => {
  const e = await conHistorial(4);
  const { html } = await generar(e, { presupuestoMs: 0 });
  assert.equal(e.pedidos.length, 0);
  assert.match(html, /4 audios o imágenes del historial no se incluyen en el resumen/);
  const e2 = await conHistorial(4);
  await generar(e2, { topeRecuperar: 2 });
  assert.equal(e2.pedidos.length, 2);
});

test('si WhatsApp ya no tiene el audio, el reporte sale igual y lo avisa', async () => {
  const e = await conHistorial(2);
  e.recuperar = async () => ({ estado: 502, cuerpo: { error: 'ya no está' } });
  const { html } = await generar(e);
  assert.match(html, /2 audios o imágenes del historial no se incluyen en el resumen/);
});

test('lo que no trae datos para pedirse a WhatsApp no se intenta, pero sí se cuenta', async () => {
  const e = await conHistorial(1, { sinDatos: 2 });
  const { html } = await generar(e);
  assert.deepEqual(e.pedidos, ['h1']);
  assert.match(html, /2 audios o imágenes del historial no se incluyen en el resumen/);
});

test('sin función de recuperación, todo sigue como antes: sin llamadas a WhatsApp', async () => {
  const e = await conHistorial(2);
  const { fetchFn } = await generar(e, { recuperar: undefined });
  assert.equal(e.pedidos.length, 0);
  assert.equal(fetchFn.llamadas.filter((b) => b.includes('audio/ogg')).length, 0);
});

test('con transcripción local, el audio del resumen no se manda a Gemini', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'l1', chat: CHAT, tipo: 'audio', texto: '', mediaId: 'ML', mimetype: 'audio/ogg', fecha: '2026-11-09T10:00:00Z', propio: false });
  await almacen.guardarMedio({ chat: CHAT, mediaId: 'ML', mimetype: 'audio/ogg', buffer: Buffer.from('ogg-local') });
  const fetchFn = fakeFetch();
  const transcribirLocal = async () => 'dicho en local';
  await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn, transcribirLocal }, dirReportes: join(base, 'r'),
  });
  assert.equal(fetchFn.llamadas.filter((b) => b.includes('audio/ogg')).length, 0, 'ningún audio sale a Gemini');
  assert.ok(fetchFn.llamadas.some((b) => b.includes('dicho en local')), 'el texto local llega al resumen');
});

// ---------- no regenerar lo que ya existe (cada resumen cuesta) ----------

async function conUnMensaje() {
  const e = await montar(true);
  await e.almacen.guardar({ id: 'u1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  e.fetchFn = fakeFetch();
  e.pedir = (extra = {}) => generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen: e.almacen, vigilados: e.vigilados, medios: { apiKey: 'k', fetchFn: e.fetchFn }, dirReportes: join(e.base, 'r'), ...extra,
  });
  return e;
}

test('pedir otra vez el mismo resumen devuelve el que ya existe y no llama a Gemini', async () => {
  const e = await conUnMensaje();
  const a = await e.pedir();
  const llamadas = e.fetchFn.llamadas.length;
  assert.ok(llamadas > 0);
  assert.equal(a.reutilizado, undefined);
  const b = await e.pedir();
  assert.equal(b.id, a.id);
  assert.equal(b.url, a.url);
  assert.equal(b.reutilizado, true);
  assert.equal(b.nuevos, 0);
  assert.match(b.creado, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(e.fetchFn.llamadas.length, llamadas, 'la segunda vez no gasta nada');
});

test('si llegaron mensajes después del resumen avisa cuántos, pero igual no regenera solo', async () => {
  const e = await conUnMensaje();
  const a = await e.pedir();
  const llamadas = e.fetchFn.llamadas.length;
  await e.almacen.guardar({ id: 'u2', chat: CHAT, tipo: 'texto', texto: 'otro', fecha: '2026-11-09T11:00:00Z', propio: false });
  await e.almacen.guardar({ id: 'u3', chat: CHAT, tipo: 'texto', texto: 'y otro', fecha: '2026-11-09T12:00:00Z', propio: false });
  const b = await e.pedir();
  assert.equal(b.id, a.id);
  assert.equal(b.nuevos, 2);
  assert.equal(e.fetchFn.llamadas.length, llamadas);
});

test('regenerar: true sí genera uno nuevo, y ese pasa a ser el que se devuelve después', async () => {
  const e = await conUnMensaje();
  const a = await e.pedir();
  const llamadas = e.fetchFn.llamadas.length;
  const b = await e.pedir({ regenerar: true });
  assert.notEqual(b.id, a.id);
  assert.equal(b.reutilizado, undefined);
  assert.ok(e.fetchFn.llamadas.length > llamadas);
  const c = await e.pedir();
  assert.equal(c.id, b.id);
  assert.equal(c.reutilizado, true);
});

test('otro periodo u otro chat no reutilizan el resumen', async () => {
  const e = await conUnMensaje();
  const a = await e.pedir();
  const otroPeriodo = await e.pedir({ hasta: '2026-11-11T00:00:00Z' });
  assert.notEqual(otroPeriodo.id, a.id);
  assert.equal(otroPeriodo.reutilizado, undefined);
});

test('si el archivo del resumen ya no existe se genera de nuevo', async () => {
  const e = await conUnMensaje();
  const a = await e.pedir();
  await rm(join(e.base, 'r', `${a.id}.html`));
  const b = await e.pedir();
  assert.notEqual(b.id, a.id);
  assert.equal(b.reutilizado, undefined);
});

test('dos peticiones iguales a la vez generan una sola vez', async () => {
  const e = await conUnMensaje();
  const [a, b] = await Promise.all([e.pedir(), e.pedir()]);
  assert.equal(a.id, b.id);
  assert.equal(e.fetchFn.llamadas.filter((c) => c.includes('Conversación:')).length, 1);
});

// ---------- datos para el paquete del agente ----------

test('el reporte estructurado guarda sus datos (resumen y conversación) y lo ofrece para el agente', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'p1', chat: CHAT, tipo: 'texto', texto: 'buen día', fecha: '2026-11-09T09:58:00Z', propio: false, nombre: 'Ana' });
  await almacen.guardar({ id: 'p2', chat: CHAT, tipo: 'texto', texto: 'ocupo 50 copias', fecha: '2026-11-09T10:00:00Z', propio: false, nombre: 'Ana' });
  await almacen.guardar({ id: 'p3', chat: CHAT, tipo: 'texto', texto: 'va', fecha: '2026-11-09T10:01:00Z', propio: true, nombre: 'JP' });
  const datos = { tareas: [{ tarea: 'Entregar 50 copias', requisitos: ['Papel bond'], plazo: 'viernes', entregable: 'Copias', mensaje: 'ocupo 50 copias', quien: 'Ana', cuando: '' }], temas: [], personal: [] };
  const fetchFn = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(datos) }] } }] }), { status: 200 });
  const { id } = await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z', nombre: 'Ana',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(base, 'r'),
  });
  const guardado = JSON.parse(await readFile(join(base, 'r', `${id}.json`), 'utf8'));
  assert.equal(guardado.id, id);
  assert.equal(guardado.chat, CHAT);
  assert.equal(guardado.nombre, 'Ana');
  assert.equal(guardado.conversacion.length, 3);
  assert.equal(guardado.conversacion[2].quien, 'Yo');
  assert.equal(guardado.resumen.tareas[0].mensajeId, 'p2');
  assert.deepEqual(guardado.resumen.tareas[0].requisitos, ['Papel bond']);
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.match(html, /Copiar para IA/);
  assert.match(html, new RegExp(`/reportes/${id}\\.zip`));
  assert.match(html, /<details class="hilo">/);
});

test('un reporte en texto plano (sin estructura) no ofrece paquete', async () => {
  const { base, vigilados, almacen } = await montar(true);
  await almacen.guardar({ id: 'q1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  const { id } = await generarReporte({
    chat: CHAT, desde: '2026-11-09T00:00:00Z', hasta: '2026-11-10T00:00:00Z',
    almacen, vigilados, medios: { apiKey: 'k', fetchFn: fakeFetch() }, dirReportes: join(base, 'r'),
  });
  const html = await readFile(join(base, 'r', `${id}.html`), 'utf8');
  assert.ok(!html.includes("Copiar para IA"));
  await assert.rejects(() => readFile(join(base, 'r', `${id}.json`)), /ENOENT/);
});

// ---------- progreso visible mientras se genera ----------

test('mientras se genera se puede consultar la fase y los contadores; al terminar ya no hay progreso', async () => {
  const e = await conHistorial(3);
  const vistas = [];
  const mirar = () => { const p = progresoReporte({ chat: CHAT, ...periodo }); if (p) vistas.push(`${p.fase}:${p.hecho ?? ''}/${p.total ?? ''}`); };
  assert.equal(progresoReporte({ chat: CHAT, ...periodo }), null, 'antes de empezar no hay progreso');
  const inner = fakeFetch();
  const fetchFn = async (url, opts) => { mirar(); return inner(url, opts); };
  const recuperar = async (a) => { mirar(); return e.recuperar(a); };
  await generarReporte({
    chat: CHAT, ...periodo, almacen: e.almacen, vigilados: e.vigilados, medios: { apiKey: 'k', fetchFn },
    dirReportes: join(e.base, 'r'), recuperar,
  });
  assert.ok(vistas.some((v) => v.startsWith('cargando:')), vistas.join(' '));
  assert.ok(vistas.some((v) => /^transcribiendo:\d\/3$/.test(v)), vistas.join(' '));
  assert.ok(vistas.some((v) => v.startsWith('resumiendo')), vistas.join(' '));
  assert.equal(vistas.findIndex((v) => v.startsWith('cargando')) < vistas.findIndex((v) => v.startsWith('transcribiendo')), true, 'las fases van en orden');
  assert.equal(progresoReporte({ chat: CHAT, ...periodo }), null, 'al terminar se limpia');
});

test('si la generación falla también se limpia el progreso', async () => {
  const e = await montar(true);
  await e.almacen.guardar({ id: 'z1', chat: CHAT, tipo: 'texto', texto: 'hola', fecha: '2026-11-09T10:00:00Z', propio: false });
  const fetchFn = async () => { throw new Error('sin red'); };
  await assert.rejects(() => generarReporte({ chat: CHAT, ...periodo, almacen: e.almacen, vigilados: e.vigilados, medios: { apiKey: 'k', fetchFn }, dirReportes: join(e.base, 'r') }));
  assert.equal(progresoReporte({ chat: CHAT, ...periodo }), null);
});
