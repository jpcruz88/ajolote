// Stickers propios que el agente manda en los chats visibles. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearEnvio } from '../src/envio.js';
import { crearClienteEvolution } from '../src/evolution.js';

const A = '55000001@s.whatsapp.net';
const B = '55000002@s.whatsapp.net';

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'stickers-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const msg = (id, chat) => ({ id, chat, fecha: new Date().toISOString(), nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola' });
    await almacen.guardarLote([msg('1', A), msg('2', B)]);
    const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
    await marcas.marcar(A, true);
    const dirStickers = join(dir, 'stickers');
    await mkdir(dirStickers);
    await writeFile(join(dirStickers, 'saludo.webp'), 'imagen-de-saludo');
    await writeFile(join(dirStickers, 'listo.webp'), 'imagen-de-listo');
    const enviados = [];
    const evolution = { enviarSticker: async (chat, datos, extra) => { enviados.push({ chat, datos, extra }); return { key: { id: 'S1' } }; } };
    const borradores = crearBorradores({ archivo: join(dir, 'b.json') });
    const envio = crearEnvio({ almacen, evolution, borradores, dirStickers });
    const api = crearApiAgente({ almacen, marcas, borradores, envio, nombreDe: async () => 'Ana', clave: async () => 'k', archivoOrdenes: join(dir, 'o.json') });
    const pedir = (metodo, ruta, cuerpo) => api({ metodo, ruta, cuerpo, cabeceras: { 'x-clave-agente': 'k' } });
    await fn({ pedir, enviados, almacen });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('lista los stickers disponibles por su nombre', () => con(async ({ pedir }) => {
  assert.deepEqual((await pedir('GET', '/agente/stickers')).cuerpo, { stickers: ['listo', 'saludo'] });
}));

test('manda el sticker pedido, citando si se indica, y lo anota en el chat', () => con(async ({ pedir, enviados, almacen }) => {
  const r = await pedir('POST', '/agente/sticker', { chat: A, sticker: 'saludo', responde: '1' });
  assert.equal(r.estado, 200);
  assert.equal(enviados[0].datos, Buffer.from('imagen-de-saludo').toString('base64'));
  assert.equal(enviados[0].extra.cita.key.id, '1');
  const ultimo = (await almacen.leer({ chat: A })).at(-1);
  assert.equal(ultimo.propio, true);
  assert.equal(ultimo.texto, '(sticker: saludo)');
}));

test('ni nombres inventados o con rutas, ni chats que no son visibles', () => con(async ({ pedir, enviados }) => {
  for (const sticker of ['otro', '../o', 'saludo.webp', undefined]) {
    assert.equal((await pedir('POST', '/agente/sticker', { chat: A, sticker })).estado, 400, String(sticker));
  }
  assert.equal((await pedir('POST', '/agente/sticker', { chat: B, sticker: 'saludo' })).estado, 404);
  assert.deepEqual(enviados, []);
}));

test('Evolution recibe el sticker en sendSticker', async () => {
  const vistas = [];
  const fetchFn = async (url, o) => { vistas.push({ url, cuerpo: JSON.parse(o.body) }); return { ok: true, json: async () => ({}) }; };
  await crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'i', fetchFn }).enviarSticker(A, 'QUJD', {});
  assert.deepEqual(vistas, [{ url: 'http://e/message/sendSticker/i', cuerpo: { number: A, sticker: 'QUJD' } }]);
});

test('wa.mjs pide la lista y manda un sticker', () => con(async () => {
  const pedidos = [];
  const servidor = createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (d) => { cuerpo += d; });
    req.on('end', () => { pedidos.push(`${req.method} ${req.url} ${cuerpo}`); res.end('{}'); });
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const dir = await mkdtemp(join(tmpdir(), 'wa-'));
  try {
    await writeFile(join(dir, 'clave'), 'k');
    const env = { ...process.env, GANDALF_SERVIDOR: '', GANDALF_URL: `http://127.0.0.1:${servidor.address().port}`, GANDALF_CLAVE_ARCHIVO: join(dir, 'clave') };
    const wa = (...args) => promisify(execFile)(process.execPath, [fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url)), ...args], { env });
    await wa('stickers');
    await wa('sticker', A, 'saludo', '1');
    assert.deepEqual(pedidos, ['GET /agente/stickers ', `POST /agente/sticker ${JSON.stringify({ chat: A, sticker: 'saludo', responde: '1' })}`]);
  } finally {
    servidor.close();
    await rm(dir, { recursive: true, force: true });
  }
}));
