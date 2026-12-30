// Cada orden va al agente que sigue ese chat. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';

const A = '55000001@s.whatsapp.net';
const C = '55000003@s.whatsapp.net';
const INICIO = Date.parse('2026-11-10T18:00:00.000Z');

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'reparto-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  for (const chat of [A, C]) {
    await almacen.guardarLote([{ id: `hola-${chat}`, chat, fecha: new Date(INICIO - 60_000).toISOString(), nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola' }]);
    await marcas.marcar(chat, true);
  }
  const reloj = { ahora: INICIO };
  const api = crearApiAgente({ almacen, marcas, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Ana', clave: async () => 'k', ahora: () => reloj.ahora, archivoOrdenes: join(dir, 'ordenes.json') });
  const pedir = async (chat) => (await api({ metodo: 'POST', ruta: '/agente/ordenes', cuerpo: chat ? { chat } : {}, cabeceras: { 'x-clave-agente': 'k' } })).cuerpo.ordenes.map((o) => o.id);
  const ordenar = (chat, id) => almacen.guardarLote([{ id, chat, fecha: new Date(reloj.ahora).toISOString(), nombre: 'Yo', propio: true, tipo: 'texto', texto: '@Gandalf revisa' }]);
  const pasar = (segundos) => { reloj.ahora += segundos * 1000; };
  try { await fn({ pedir, ordenar, pasar }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('la orden de un chat seguido solo la toma quien lo sigue', () => con(async ({ pedir, ordenar, pasar }) => {
  await pedir(A);
  pasar(70);
  await ordenar(A, '1');
  assert.deepEqual(await pedir(C), []);
  assert.deepEqual(await pedir(), []);
  assert.deepEqual(await pedir(A), ['1']);
}));

test('si nadie sigue el chat, la toma quien esté escuchando', () => con(async ({ pedir, ordenar, pasar }) => {
  pasar(70);
  await ordenar(A, '1');
  assert.deepEqual(await pedir(C), ['1']);
  await ordenar(C, '2');
  await pedir(A);
  assert.deepEqual(await pedir(), []);
}));

test('a los tres minutos sin consultar, el chat deja de estar seguido', () => con(async ({ pedir, ordenar, pasar }) => {
  await pedir(A);
  pasar(170);
  await ordenar(A, '1');
  assert.deepEqual(await pedir(C), []);
  pasar(20);
  assert.deepEqual(await pedir(C), ['1']);
}));

test('recién reiniciado el servicio espera a saber quién sigue cada chat', () => con(async ({ pedir, ordenar, pasar }) => {
  await ordenar(A, '1');
  await ordenar(C, '2');
  assert.deepEqual(await pedir(), []);
  assert.deepEqual(await pedir(C), ['2']);
  pasar(61);
  assert.deepEqual(await pedir(C), ['1']);
}));

test('«esperar» dice qué chat sigue al pedir las órdenes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-rep-'));
  const cuerpos = [];
  const s = createServer(async (req, res) => {
    let cuerpo = '';
    for await (const t of req) cuerpo += t;
    if (req.method === 'POST') cuerpos.push(JSON.parse(cuerpo));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.method === 'POST' ? { ordenes: [{ id: '1' }] } : { mensajes: [] }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'k');
  const WA = fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url));
  try {
    await new Promise((resolver) => {
      const p = spawn(process.execPath, [WA, 'esperar', A], { env: { ...process.env, AJOLOTE_URL: `http://127.0.0.1:${s.address().port}`, AJOLOTE_CLAVE_ARCHIVO: join(dir, 'clave'), AJOLOTE_SERVIDOR: '' }, stdio: 'ignore' });
      p.on('close', resolver);
    });
    assert.deepEqual(cuerpos, [{ chat: A }]);
  } finally {
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
});
