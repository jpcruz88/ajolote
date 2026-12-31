// Lo que manda el agente sale con una pausa («escribiendo…»), de uno en uno. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio, crearPausa } from '../src/envio.js';
import { crearClienteEvolution } from '../src/evolution.js';

const G = '120363000000000001@g.us';

test('la pausa se parece a leer y teclear: crece con el texto, varía y nunca pasa de un minuto', () => {
  const corta = crearPausa({ azar: () => 0 });
  assert.equal(corta(''), 6000);
  assert.equal(corta('a'.repeat(200)), 42000);
  assert.equal(corta('a'.repeat(5000)), 60000);
  assert.equal(crearPausa({ azar: () => 1 })(''), 12000);
});

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'pausa-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  await almacen.guardarLote([{ id: 'm1', chat: G, fecha: '2026-11-10T12:00:00.000Z', nombre: 'Ana', autor: '99000001@lid', propio: false, tipo: 'texto', texto: 'hola', esGrupo: true }]);
  const dirStickers = join(dir, 'stickers');
  await mkdir(dirStickers);
  await writeFile(join(dirStickers, 'listo.webp'), 'x');
  const salidas = [];
  let aLaVez = 0;
  const salir = async (tipo, extra) => {
    aLaVez += 1;
    const juntos = aLaVez;
    await new Promise((r) => setTimeout(r, 15));
    aLaVez -= 1;
    salidas.push({ tipo, demora: extra.demora, juntos });
    return { key: { id: `E${salidas.length}` }, messageTimestamp: 1796000000 };
  };
  const evolution = { enviarTexto: (c, t, extra) => salir('texto', extra), enviarSticker: (c, d, extra) => salir('sticker', extra) };
  const envio = crearEnvio({ almacen, evolution, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), dirStickers, pausa: () => 4000 });
  try { await fn({ envio, salidas }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('los envíos del agente llevan pausa y salen de uno en uno', () => con(async ({ envio, salidas }) => {
  await Promise.all([
    envio.enviar({ chat: G, texto: 'va', estricto: true }),
    envio.enviarSticker({ chat: G, nombre: 'listo' }),
  ]);
  assert.deepEqual(salidas.map((s) => [s.demora, s.juntos]), [[4000, 1], [4000, 1]]);
}));

test('lo que el dueño manda a mano desde el panel sale sin pausa', () => con(async ({ envio, salidas }) => {
  await envio.enviar({ chat: G, texto: 'va' });
  assert.equal(salidas[0].demora, undefined);
}));

test('la pausa llega a Evolution como «delay»', async () => {
  const cuerpos = [];
  const cliente = crearClienteEvolution({ url: 'http://evolution.test', apiKey: 'k', instancia: 'i', fetchFn: async (u, o) => { cuerpos.push(JSON.parse(o.body)); return { ok: true, json: async () => ({}) }; } });
  await cliente.enviarTexto(G, 'va', { demora: 4000 });
  await cliente.enviarSticker(G, 'eA==', { demora: 3000 });
  await cliente.enviarTexto(G, 'va');
  assert.deepEqual(cuerpos.map((c) => c.delay), [4000, 3000, undefined]);
});

test('Evolution tarda lo que dura la pausa: la pausa no cuenta contra el tiempo de espera', async () => {
  const fetchFn = async (u, o) => {
    await new Promise((r) => setTimeout(r, 60));
    o.signal.throwIfAborted();
    return { ok: true, json: async () => ({}) };
  };
  const cliente = crearClienteEvolution({ url: 'http://evolution.test', apiKey: 'k', instancia: 'i', fetchFn, timeoutMs: 20 });
  await cliente.enviarTexto(G, 'va', { demora: 1000 });
  await cliente.enviarSticker(G, 'eA==', { demora: 1000 });
});
