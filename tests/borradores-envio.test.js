// Borradores y envío aprobado. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio } from '../src/envio.js';
import { crearClienteEvolution } from '../src/evolution.js';

const A = '55000001@s.whatsapp.net';
const G = '120363000000000001@g.us';
const msg = (chat, id, extra = {}) => ({ id, chat, fecha: '2026-11-10T12:00:00.000Z', nombre: 'X', propio: false, tipo: 'texto', texto: 'hola', ...extra });

async function con(fn, { falla } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'envio-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  await almacen.guardarLote([msg(A, '1'), msg(G, '2'), msg('ig:abc', '3')]);
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const enviados = [];
  let n = 0;
  const evolution = {
    async enviarTexto(chat, texto) {
      if (falla?.()) throw new Error('Evolution respondió 500');
      enviados.push([chat, texto]);
      n += 1;
      return { key: { id: `E${n}` }, messageTimestamp: 1796000000 };
    },
    marcarNoDisponible: async () => {},
  };
  try { await fn({ dir, almacen, borradores, enviados, envio: crearEnvio({ almacen, evolution, borradores }) }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('un borrador nuevo del mismo chat reemplaza al anterior y el archivo queda 0600', () => con(async ({ dir, borradores }) => {
  const uno = await borradores.proponer({ chat: A, texto: 'va' });
  const dos = await borradores.proponer({ chat: A, texto: 'va mañana', motivo: 'preguntó fecha' });
  assert.notEqual(uno.id, dos.id);
  assert.deepEqual((await borradores.pendientes()).map((b) => [b.id, b.texto, b.motivo, b.autor]), [[dos.id, 'va mañana', 'preguntó fecha', 'agente']]);
  assert.equal((await stat(join(dir, 'borradores.json'))).mode & 0o777, 0o600);
  await assert.rejects(borradores.proponer({ chat: A, texto: '   ' }), { entrada: true });
  await assert.rejects(borradores.proponer({ chat: A, texto: 'x'.repeat(4001) }), { entrada: true });
}));

test('aprobar envía lo que se vio, guarda el mensaje propio y anota la corrección', () => con(async ({ almacen, borradores, envio, enviados }) => {
  const b = await borradores.proponer({ chat: A, texto: 'Claro que sí' });
  await envio.enviar({ id: b.id, texto: 'sale, va' });
  assert.deepEqual(enviados, [[A, 'sale, va']]);
  assert.deepEqual(await borradores.pendientes(), []);
  const ultimo = (await almacen.leer({ chat: A })).at(-1);
  assert.deepEqual([ultimo.id, ultimo.propio, ultimo.texto], ['E1', true, 'sale, va']);
  assert.deepEqual(await borradores.correcciones(A), [{ original: 'Claro que sí', texto: 'sale, va' }]);
  await assert.rejects(envio.enviar({ id: b.id, texto: 'sale, va' }), { conflicto: true });
  assert.equal(enviados.length, 1);
}));

test('dos toques a la vez envían una sola vez', () => con(async ({ borradores, envio, enviados }) => {
  const b = await borradores.proponer({ chat: G, texto: 'listo' });
  const r = await Promise.allSettled([envio.enviar({ id: b.id, texto: 'listo' }), envio.enviar({ id: b.id, texto: 'listo' })]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(enviados.length, 1);
}));

test('si el envío falla el borrador sigue pendiente y no se reintenta', () => {
  let intentos = 0;
  return con(async ({ almacen, borradores, envio }) => {
    const b = await borradores.proponer({ chat: A, texto: 'va' });
    await assert.rejects(envio.enviar({ id: b.id, texto: 'va' }), { envio: true });
    assert.equal(intentos, 1);
    assert.equal((await borradores.pendientes())[0].id, b.id);
    assert.equal((await almacen.leer({ chat: A })).length, 1);
  }, { falla: () => { intentos += 1; return true; } });
});

test('respuesta a mano: solo a un chat de WhatsApp que ya existe, y quita el borrador que sobraba', () => con(async ({ borradores, envio, enviados }) => {
  await borradores.proponer({ chat: A, texto: 'viejo' });
  await envio.enviar({ chat: A, texto: 'yo contesto' });
  assert.deepEqual(await borradores.pendientes(), []);
  for (const chat of ['55000009@s.whatsapp.net', 'ig:abc', '']) await assert.rejects(envio.enviar({ chat, texto: 'x' }), { entrada: true });
  await assert.rejects(envio.enviar({ chat: A, texto: '  ' }), { entrada: true });
  assert.equal(enviados.length, 1);
}));

test('Evolution: enviar texto usa /message/sendText con el id del chat', async () => {
  const llamadas = [];
  const c = crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'i', fetchFn: async (url, o) => { llamadas.push([url, JSON.parse(o.body)]); return { ok: true, json: async () => ({ key: { id: 'z' } }) }; } });
  assert.deepEqual(await c.enviarTexto(G, 'hola'), { key: { id: 'z' } });
  assert.deepEqual(llamadas, [['http://e/message/sendText/i', { number: G, text: 'hola' }]]);
});
