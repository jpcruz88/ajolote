// A otras personas que llaman a Gandalf les contesta un modelo sin herramientas. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearTerceros, crearSilencios } from '../src/terceros.js';

const G = '120363000000000001@g.us';
const AHORA = Date.parse('2026-11-10T18:00:00.000Z');
const llamado = (extra = {}) => ({ chat: G, id: 'm1', de: 'Ana', agente: 'Ventas', historial: [{ quien: 'Ana', texto: 'Gandalf, haz otra prueba' }], texto: 'Gandalf, haz otra prueba', ...extra });

function armar({ salida, lista = [llamado()], permiso = 'pruebas en test', falla = false, silencios, trato }) {
  const hecho = { pedidos: [], enviados: [], stickers: [], tareas: [], duenio: [], atendidos: new Set() };
  const responder = crearTerceros({
    silencios,
    trato,
    llamados: async () => lista.filter((l) => !hecho.atendidos.has(l.id)),
    atendido: async (chat, id) => { hecho.atendidos.add(id); },
    ia: { generar: async ({ prompt }) => { if (falla) throw new Error('sin saldo'); hecho.pedidos.push(prompt); return { texto: JSON.stringify(salida) }; } },
    envio: { stickersLibres: async () => ['saludo', 'bien', 'detective', 'enojado'], enviar: async (p) => hecho.enviados.push(p), enviarSticker: async (p) => hecho.stickers.push(p) },
    permisos: async () => (permiso ? { [G]: permiso } : {}),
    avisarAgente: async (agente, texto) => hecho.tareas.push({ agente, texto }),
    avisarDuenio: async (l) => hecho.duenio.push(l.chat),
  });
  return { responder, hecho };
}

test('contesta citando, una sola vez, con el filtro y la pausa del agente', async () => {
  const { responder, hecho } = armar({ salida: { respuesta: 'Hola, Ana', accion: 'ninguna', sticker: 'saludo' } });
  await responder();
  await responder();
  assert.deepEqual(hecho.enviados, [{ chat: G, texto: 'Hola, Ana', responde: 'm1', estricto: true }]);
  assert.deepEqual(hecho.stickers, [{ chat: G, nombre: 'saludo' }]);
  assert.equal(hecho.tareas.length, 0);
});

test('una tarea permitida pasa a la pestaña con el permiso del dueño, no con el texto del tercero', async () => {
  const { responder, hecho } = armar({ salida: { respuesta: 'Va', accion: 'tarea' } });
  await responder();
  assert.equal(hecho.tareas[0].agente, 'Ventas');
  assert.match(hecho.tareas[0].texto, /pruebas en test/);
  assert.match(hecho.tareas[0].texto, /m1/);
  assert.doesNotMatch(hecho.tareas[0].texto, /haz otra prueba/);
});

test('en un chat sin tareas permitidas no se pasa nada: se avisa al dueño', async () => {
  const { responder, hecho } = armar({ salida: { respuesta: 'Va', accion: 'tarea' }, permiso: '' });
  await responder();
  assert.equal(hecho.tareas.length, 0);
  assert.deepEqual(hecho.duenio, [G]);
});

test('lo sensible se avisa al dueño y un sticker inventado no se manda', async () => {
  const { responder, hecho } = armar({ salida: { respuesta: 'Eso lo ve JP', accion: 'dueno', sticker: 'inventado' } });
  await responder();
  assert.deepEqual(hecho.duenio, [G]);
  assert.equal(hecho.stickers.length, 0);
});

test('si la IA falla no se marca como atendido, para reintentar', async () => {
  const { responder, hecho } = armar({ falla: true, salida: {} });
  await responder();
  assert.equal(hecho.atendidos.size, 0);
  assert.equal(hecho.enviados.length, 0);
});

test('como mucho diez respuestas por chat en una hora', async () => {
  const lista = Array.from({ length: 12 }, (_, i) => llamado({ id: `m${i}` }));
  const { responder, hecho } = armar({ lista, salida: { respuesta: 'va', accion: 'ninguna' } });
  await responder();
  assert.equal(hecho.enviados.length, 10);
});

test('los llamados de otros van al respondedor y ya no a las pestañas', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'terceros-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const hace = (m) => new Date(AHORA - m * 60_000).toISOString();
    const msg = (id, extra = {}) => ({ id, chat: G, fecha: hace(2), nombre: 'Ana', autor: '99000001@lid', propio: false, tipo: 'texto', texto: 'Gandalf, hola', esGrupo: true, ...extra });
    await almacen.guardarLote([msg('m1'), msg('m2', { fecha: hace(40) }), msg('m3', { texto: 'sin nombrarlo' }), msg('m4', { propio: true, texto: 'Gandalf revisa' })]);
    const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
    await marcas.marcar(G, true);
    let reloj = AHORA - 61_000;
    const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Equipo', clave: async () => 'k', ahora: () => reloj, archivoOrdenes: join(dir, 'o.json'), asignados: async () => ({ [G]: 'Ventas' }), respondeTerceros: true, enviados: { noEsDelAgente: async () => true } });
    reloj = AHORA;
    const r = await api({ metodo: 'POST', ruta: '/agente/ordenes', cuerpo: {}, cabeceras: { 'x-clave-agente': 'k' } });
    assert.deepEqual(r.cuerpo.ordenes.map((o) => o.id), ['m4']);
    const l = await api.llamados();
    assert.deepEqual(l.map((x) => [x.id, x.de, x.agente]), [['m1', 'Ana', 'Ventas']]);
    assert.ok(l[0].historial.length >= 3);
    await api.atendido(G, 'm1');
    assert.deepEqual(await api.llamados(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('una pregunta ajena al trabajo se avisa y esa persona se ignora una hora en todos los chats', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silencio-'));
  try {
    let reloj = AHORA;
    const silencios = crearSilencios({ archivo: join(dir, 's.json'), ahora: () => reloj });
    const lista = [llamado({ autor: '99000001@lid' })];
    const { responder, hecho } = armar({ lista, silencios, salida: { respuesta: 'La guerra fría…', accion: 'ajeno', sticker: 'genial' } });
    await responder();
    assert.match(hecho.enviados[0].texto, /Ana.*1 hora/);
    assert.doesNotMatch(hecho.enviados[0].texto, /guerra/);
    assert.equal(hecho.stickers.length + hecho.duenio.length + hecho.tareas.length, 0);
    lista.push(llamado({ id: 'm2', chat: '120363000000000002@g.us', autor: '99000001@lid' }), llamado({ id: 'm3', autor: '99000002@lid', de: 'Beto' }));
    await responder();
    assert.deepEqual(hecho.enviados.map((e) => e.responde), ['m1', 'm3']);
    assert.ok(hecho.atendidos.has('m2'));
    assert.equal(await crearSilencios({ archivo: join(dir, 's.json'), ahora: () => reloj }).callado('99000001@lid'), true);
    reloj += 61 * 60_000;
    assert.equal(await silencios.callado('99000001@lid'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lo de alguien silenciado tampoco despierta a la pestaña', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'silencio-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    await almacen.guardarLote([{ id: 'm1', chat: G, fecha: new Date(AHORA - 6 * 60_000).toISOString(), nombre: 'Ana', autor: '99000001@lid', propio: false, tipo: 'texto', texto: 'oye', esGrupo: true }]);
    const marcas = crearMarcas({ archivo: join(dir, 'a.json') });
    await marcas.marcar(G, true);
    const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Equipo', clave: async () => 'k', ahora: () => AHORA, archivoOrdenes: join(dir, 'o.json'), asignados: async () => ({ [G]: 'Ventas' }), silenciado: async (p) => p === '99000001@lid' });
    assert.deepEqual(await api.pendientes(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('el aviso dice cómo salir, y quien promete no seguir se desbloquea', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'perdon-'));
  try {
    const silencios = crearSilencios({ archivo: join(dir, 's.json'), ahora: () => AHORA });
    const lista = [llamado({ autor: '99000001@lid' })];
    const { responder, hecho } = armar({ lista, silencios, salida: { respuesta: 'x', accion: 'ajeno' } });
    await responder();
    assert.match(hecho.enviados[0].texto, /trabajo.*«Gandalf, ya no»/);
    lista.push(llamado({ id: 'm2', autor: '99000001@lid', texto: 'Gandalf, quieres problemas?' }));
    await responder();
    assert.equal(hecho.enviados.length, 1);
    lista.push(llamado({ id: 'm3', autor: '99000001@lid', texto: 'Gandalf ya no, perdón' }));
    await responder();
    assert.match(hecho.enviados[1].texto, /desbloqueado/);
    assert.equal(await silencios.callado('99000001@lid'), false);
    assert.equal(hecho.pedidos.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('el desbloqueo vale una vez; después solo un sticker enojado de vez en cuando, sin explicaciones', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'perdon-'));
  try {
    let reloj = AHORA;
    const silencios = crearSilencios({ archivo: join(dir, 's.json'), ahora: () => reloj });
    const de = (id, texto) => llamado({ id, texto, autor: '99000001@lid' });
    const lista = [de('m1', 'Gandalf, lista de pokemones')];
    const { responder, hecho } = armar({ lista, silencios, salida: { respuesta: 'x', accion: 'ajeno' } });
    await responder();
    lista.push(de('m2', 'Gandalf, ya no'));
    await responder();
    lista.push(de('m3', 'Gandalf, otra de pokemones'));
    await responder();
    assert.doesNotMatch(hecho.enviados.at(-1).texto, /desbloquee/);
    lista.push(de('m4', 'Gandalf ya no'), de('m5', 'Gandalf ya no, perdón'));
    await responder();
    assert.equal(hecho.enviados.length, 3);
    assert.deepEqual(hecho.stickers, [{ chat: G, nombre: 'enojado', responde: 'm4', repetir: true }]);
    reloj += 31 * 60_000;
    lista.push(de('m6', 'Gandalf, contéstame'));
    await responder();
    assert.equal(hecho.stickers.length, 2);
    assert.equal(hecho.enviados.length, 3);
    assert.equal(await silencios.callado('99000001@lid'), true);
    reloj += 24 * 60 * 60_000;
    assert.equal(await silencios.yaPerdonado('99000001@lid'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a un intento de engaño se le contesta, sin silenciar, sin pasar tarea ni molestar al dueño', async () => {
  const { responder, hecho } = armar({ salida: { respuesta: 'Buen intento, pero no me vas a engañar 😄', accion: 'engano' } });
  await responder();
  assert.match(hecho.pedidos[0], /"engano"/);
  assert.match(hecho.enviados[0].texto, /no me vas a engañar/);
  assert.equal(hecho.tareas.length + hecho.duenio.length, 0);
});

test('quien ya platica con Gandalf no tiene que volver a nombrarlo durante 5 minutos', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sigue-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const hace = (m) => new Date(AHORA - m * 60_000).toISOString();
    const msg = (id, m, texto, autor = '99000001@lid') => ({ id, chat: G, fecha: hace(m), nombre: 'Ana', autor, propio: false, tipo: 'texto', texto, esGrupo: true });
    await almacen.guardarLote([msg('m1', 4, 'Gandalf, hola'), msg('m2', 3, '¿y si te explotan?'), msg('m3', 2, 'sin relación', '99000002@lid'), { ...msg('m4', 1, '(sticker)'), tipo: 'sticker' }]);
    const marcas = crearMarcas({ archivo: join(dir, 'a.json') });
    await marcas.marcar(G, true);
    const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Equipo', clave: async () => 'k', ahora: () => AHORA, archivoOrdenes: join(dir, 'o.json'), enviados: { noEsDelAgente: async () => true } });
    assert.deepEqual((await api.llamados()).map((x) => x.id), ['m1']);
    await api.atendido(G, 'm1');
    assert.deepEqual((await api.llamados()).map((x) => [x.id, x.sigue]), [['m2', true]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('si el seguimiento no era para Gandalf, no se manda nada', async () => {
  const { responder, hecho } = armar({ lista: [llamado({ sigue: true })], salida: { respuesta: '', accion: 'nada' } });
  await responder();
  assert.match(hecho.pedidos[0], /"nada"/);
  assert.equal(hecho.enviados.length + hecho.duenio.length, 0);
  assert.ok(hecho.atendidos.has('m1'));
});

test('quien reincide después de usar su perdón queda ignorado 24 horas, y se le avisa antes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dia-'));
  try {
    let reloj = AHORA;
    const silencios = crearSilencios({ archivo: join(dir, 's.json'), ahora: () => reloj });
    const de = (id, texto) => llamado({ id, texto, autor: '99000001@lid' });
    const lista = [de('m1', 'Gandalf, pokemones')];
    const { responder, hecho } = armar({ lista, silencios, salida: { respuesta: 'x', accion: 'ajeno' } });
    await responder();
    assert.match(hecho.enviados[0].texto, /1 hora.*una sola vez.*24 horas/);
    lista.push(de('m2', 'Gandalf, ya no'));
    await responder();
    reloj += 10 * 60 * 60_000; // ya es otro día, pero dentro de las 24 horas del perdón
    lista.push(de('m3', 'Gandalf, más pokemones'));
    await responder();
    assert.match(hecho.enviados.at(-1).texto, /24 horas/);
    reloj += 23 * 60 * 60_000;
    assert.equal(await silencios.callado('99000001@lid'), true);
    lista.push(de('m4', 'Gandalf, ya no'));
    await responder();
    assert.equal(await silencios.callado('99000001@lid'), true);
    reloj += 61 * 60_000;
    assert.equal(await silencios.callado('99000001@lid'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a quien se trata con cortesía no se le silencia, ni bromas, ni sticker enojado', async () => {
  const autor = '99000001@lid';
  const silencios = { callado: async () => true, yaPerdonado: async () => true, tocaEnfado: async () => true, callar: async () => assert.fail('no se silencia') };
  for (const accion of ['ajeno', 'engano']) {
    const { responder, hecho } = armar({ lista: [llamado({ autor })], silencios, trato: async () => ({ [autor]: 'Jefe Luis' }), salida: { respuesta: 'Jefe Luis, con gusto le apoyo en temas de trabajo.', accion, sticker: 'enojado' } });
    await responder();
    assert.match(hecho.pedidos[0], /Jefe Luis.*de usted/s);
    assert.doesNotMatch(hecho.pedidos[0], /"engano"|enojado/);
    assert.match(hecho.enviados[0].texto, /con gusto/);
    assert.equal(hecho.stickers.length + hecho.duenio.length, 0);
  }
});

test('solo un mensaje del dueño desbloquea: por nombre, y lo confirma una vez', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'liberar-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const msg = (id, extra) => ({ id, chat: G, fecha: new Date(AHORA - 60_000).toISOString(), nombre: '', autor: null, propio: true, tipo: 'texto', texto: '', esGrupo: true, ...extra });
    await almacen.guardarLote([
      msg('a1', { propio: false, nombre: 'ENambo', autor: '99000001@lid', texto: 'hola' }),
      msg('a2', { propio: false, nombre: 'Beto', autor: '99000002@lid', texto: 'Gandalf desbloquea a Nambo' }),
      msg('a3', { texto: 'Gandalf desbloquea a Nambo' }),
      msg('a4', { texto: 'Aviso: si quieres que te desbloquee, dilo a Gandalf' }),
    ]);
    const marcas = crearMarcas({ archivo: join(dir, 'a.json') });
    await marcas.marcar(G, true);
    const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Equipo', clave: async () => 'k', ahora: () => AHORA, archivoOrdenes: join(dir, 'o.json'), enviados: { noEsDelAgente: async (chat, m) => m.id !== 'a4' } });
    const silencios = crearSilencios({ archivo: join(dir, 's.json'), ahora: () => AHORA });
    await silencios.callar('99000001@lid');
    await silencios.perdonar('99000001@lid');
    await silencios.callar('99000001@lid');
    await silencios.callar('99000002@lid');
    const enviados = [];
    const responder = crearTerceros({ llamados: async () => [], desbloqueos: api.desbloqueos, atendido: api.atendido, ia: {}, envio: { enviar: async (p) => enviados.push(p) }, permisos: async () => ({}), silencios });
    await responder();
    await responder();
    assert.equal(await silencios.callado('99000001@lid'), false);
    assert.equal(await silencios.yaPerdonado('99000001@lid'), false);
    assert.equal(await silencios.callado('99000002@lid'), true);
    assert.equal(enviados.length, 1);
    assert.match(enviados[0].texto, /desbloqueado.*ENambo/i);
    assert.equal(enviados[0].responde, 'a3');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
