// Ocultar y eliminar chats. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { guardarReporte, guardarDatosReporte, registrarReporte, borrarReportesDe } from '../src/reporte.js';
import { crearPanel } from '../src/panel.js';

const A = '55000001@s.whatsapp.net';
const B = '55000002@s.whatsapp.net';
const LID = '99000001@lid';
const msg = (chat, id, extra = {}) => ({ id, chat, fecha: '2026-11-10T12:00:00.000Z', nombre: 'X', propio: false, tipo: 'texto', texto: 'hola', ...extra });

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'fuera-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  try { await fn({ dir, almacen }); } finally { await rm(dir, { recursive: true, force: true }); }
}
const chatsDe = async (almacen) => (await almacen.resumenChats()).map((c) => c.chat).sort();

test('un chat oculto sale de la lista pero se sigue guardando, y vuelve', () => con(async ({ almacen }) => {
  await almacen.guardarLote([msg(A, '1'), msg(B, '2')]);
  await almacen.ocultar(A, 'Ana');
  assert.deepEqual(await chatsDe(almacen), [B]);
  assert.equal(await almacen.guardarLote([msg(A, '3')]), 1);
  assert.deepEqual(await almacen.fuera(), [{ chat: A, estado: 'oculto', nombre: 'Ana' }]);
  await almacen.restaurar(A);
  assert.deepEqual(await chatsDe(almacen), [A, B]);
}));

test('eliminar borra mensajes y medios, y lo nuevo ya no entra, ni por su otra forma', () => con(async ({ dir, almacen }) => {
  await almacen.guardarLote([msg(LID, '1', { chatAlt: A, mediaId: 'M1', mimetype: 'image/jpeg' }), msg(B, '2')]);
  await almacen.guardarMedio({ chat: A, mediaId: 'M1', mimetype: 'image/jpeg', buffer: Buffer.from('x') });
  await almacen.eliminar(A, 'Ana');
  assert.deepEqual(await readdir(join(dir, 'media')), []);
  assert.deepEqual(await almacen.leer({ chat: A }), []);
  assert.equal(await almacen.guardarLote([msg(A, '3'), msg(LID, '4')]), 0);
  assert.equal(await almacen.resolverChat(msg(LID, '5')), null);
  assert.equal(await almacen.guardar(msg(A, '6')), false);
  assert.equal(await almacen.guardarMedio({ chat: A, mediaId: 'M2', mimetype: 'image/jpeg', buffer: Buffer.from('x') }), null);
  assert.deepEqual(await chatsDe(almacen), [B]);
  // Sigue así tras reiniciar; al permitirlo de nuevo empieza de cero.
  const otro = new Almacen({ dir, vigilados: almacen.vigilados });
  assert.equal(await otro.guardarLote([msg(A, '7')]), 0);
  await otro.restaurar(A);
  assert.equal(await otro.guardarLote([msg(A, '8')]), 1);
  assert.deepEqual((await otro.leer({ chat: A })).map((m) => m.id), ['8']);
}));

test('se borran los reportes de ese chat y ningún otro', () => con(async ({ dir }) => {
  for (const [id, chat] of [['uno-1', A], ['dos-2', B]]) {
    await guardarReporte({ dir, id, html: '<p></p>' });
    await guardarDatosReporte({ dir, id, datos: { chat } });
    await registrarReporte({ dir, entrada: { id, chat } });
  }
  await guardarReporte({ dir, id: 'viejo-3', html: '<p></p>' });
  await registrarReporte({ dir, entrada: { id: 'viejo-3', chat: A } });
  await borrarReportesDe({ dir, chats: [A] });
  assert.deepEqual((await readdir(dir)).sort(), ['dos-2.html', 'dos-2.json', 'indice.jsonl']);
  assert.ok(!(await readFile(join(dir, 'indice.jsonl'), 'utf8')).includes(A));
}));

test('el panel oculta, elimina y restaura, y quita la marca de «Preguntar»', () => con(async ({ almacen }) => {
  await almacen.guardarLote([msg(A, '1'), msg(B, '2')]);
  const marcados = new Set([A, B]);
  const borrados = [];
  const panel = crearPanel({ almacen, evolution: { listarChats: async () => [{ jid: A, nombre: '<b>Ana</b>' }] },
    marcas: { leer: async () => marcados, marcar: async (c, si) => (si ? marcados.add(c) : marcados.delete(c)) },
    borrarReportes: async (chats) => borrados.push(...chats) });
  const pedir = (cuerpo) => panel({ metodo: 'POST', ruta: '/chat/fuera', cuerpo });
  for (const malo of [{}, { chat: A, accion: 'x' }]) assert.equal((await pedir(malo)).estado, 400);
  assert.equal((await pedir({ chat: '55000009@s.whatsapp.net', accion: 'eliminar' })).estado, 404);
  const pagina = (await panel({ metodo: 'GET', ruta: '/chat', consulta: `chat=${A}` })).html;
  assert.match(pagina, /data-fuera="ocultar"/);
  assert.match(pagina, /data-fuera="eliminar"/);
  assert.equal((await pedir({ chat: A, accion: 'ocultar' })).estado, 200);
  assert.deepEqual([...marcados], [B]);
  assert.equal(borrados.length, 0);
  assert.equal((await pedir({ chat: B, accion: 'eliminar' })).estado, 200);
  assert.ok(borrados.includes(B));
  const lista = (await panel({ metodo: 'GET', ruta: '/ocultos' })).html;
  assert.match(lista, /&lt;b&gt;Ana&lt;\/b&gt;/);
  assert.match(lista, /Volver a mostrar/);
  assert.match(lista, /Volver a permitir/);
  assert.equal((await pedir({ chat: A, accion: 'volver' })).estado, 200);
  assert.deepEqual(await chatsDe(almacen), [A]);
}));
