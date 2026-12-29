// El agente entiende las imágenes: se describen al leer el chat y puede abrir el archivo. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, chmod } from 'node:fs/promises';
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
const B = '55000002@s.whatsapp.net';
const fecha = (n) => new Date(Date.UTC(2026, 10, 10, 12, 0, n)).toISOString();
const foto = (chat, id, n, extra = {}) => ({ id, chat, fecha: fecha(n), nombre: 'Ana', propio: false, tipo: 'imagen', texto: '', mediaId: id, mimetype: 'image/png', ...extra });

async function con(fn, { fotos = 1, falla = () => false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'agente-img-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  const mensajes = Array.from({ length: fotos }, (_, i) => foto(A, `F${i + 1}`, i + 1, i === 0 ? { texto: 'mira esto' } : {}));
  mensajes.push({ id: 'T', chat: A, fecha: fecha(58), nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola' });
  await almacen.guardarLote([...mensajes, foto(B, 'AJENA', 59)]);
  for (const m of [...mensajes.filter((x) => x.mediaId), foto(B, 'AJENA', 59)]) {
    await almacen.guardarMedio({ chat: m.chat, mediaId: m.mediaId, mimetype: 'image/png', buffer: Buffer.from(`png-${m.mediaId}`) });
  }
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  await marcas.marcar(A, true);
  const pedidas = [];
  const describir = async (lista) => {
    for (const m of lista) {
      pedidas.push(m.mediaId);
      if (falla(m.mediaId)) continue;
      const { ruta } = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
      await writeFile(`${ruta}.txt`, `factura de ${m.mediaId}`);
    }
  };
  const reloj = { ahora: 0 };
  const api = crearApiAgente({ almacen, marcas, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Ana', clave: async () => 'k', describir, ahora: () => reloj.ahora });
  const pedir = (ruta, consulta) => api({ metodo: 'GET', ruta, consulta: new URLSearchParams(consulta).toString(), cabeceras: { 'x-clave-agente': 'k' } });
  try { await fn({ almacen, pedir, pedidas, reloj }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('al leer el chat se describe cada imagen una sola vez', () => con(async ({ pedir, pedidas }) => {
  const uno = await pedir('/agente/chat', { chat: A });
  assert.equal(uno.cuerpo.mensajes[0].texto, 'mira esto | descripción de la imagen: factura de F1');
  await pedir('/agente/chat', { chat: A });
  assert.deepEqual(pedidas, ['F1']);
}));

test('buscar no manda imágenes a analizar, y encuentra las ya descritas', () => con(async ({ pedir, pedidas }) => {
  await pedir('/agente/buscar', { q: 'factura' });
  assert.deepEqual(pedidas, []);
  await pedir('/agente/chat', { chat: A });
  assert.equal((await pedir('/agente/buscar', { q: 'factura' })).cuerpo.resultados.length, 1);
}));

test('solo las 30 más recientes por lectura', () => con(async ({ pedir, pedidas }) => {
  await pedir('/agente/chat', { chat: A, n: 300 });
  assert.equal(pedidas.length, 30);
  assert.ok(pedidas.includes('F32') && !pedidas.includes('F2'));
}, { fotos: 32 }));

test('una imagen que falló no se reintenta hasta pasados 10 minutos', () => con(async ({ pedir, pedidas, reloj }) => {
  await pedir('/agente/chat', { chat: A });
  await pedir('/agente/chat', { chat: A });
  assert.equal(pedidas.length, 1);
  reloj.ahora = 11 * 60 * 1000;
  await pedir('/agente/chat', { chat: A });
  assert.equal(pedidas.length, 2);
}, { falla: () => true }));

test('entrega el archivo solo de imágenes de un chat visible', () => con(async ({ pedir }) => {
  const r = await pedir('/agente/imagen', { chat: A, mensaje: 'F1' });
  assert.deepEqual([r.estado, r.cuerpo.mimetype, Buffer.from(r.cuerpo.datos, 'base64').toString()], [200, 'image/png', 'png-F1']);
  for (const consulta of [{ chat: B, mensaje: 'AJENA' }, { chat: A, mensaje: 'AJENA' }, { chat: A, mensaje: 'T' }]) {
    assert.equal((await pedir('/agente/imagen', consulta)).estado, 404);
  }
}));

// El comando guarda la imagen en el equipo donde corre el agente, también si el servicio está en otro.
const WA = fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url));
const RESPUESTA = JSON.stringify({ mimetype: 'image/png', datos: Buffer.from('png-real').toString('base64'), descripcion: 'una factura' });

const correr = (args, env) => new Promise((resolver) => {
  const p = spawn(process.execPath, [WA, ...args], { env: { ...process.env, ...env } });
  let salida = '';
  p.stdout.on('data', (d) => { salida += d; });
  p.on('close', (codigo) => resolver({ codigo, salida }));
  p.stdin.end('');
});

async function revisar(r) {
  assert.equal(r.codigo, 0);
  const { archivo, descripcion, datos } = JSON.parse(r.salida);
  assert.match(archivo, /imagen\.png$/);
  assert.deepEqual([await readFile(archivo, 'utf8'), descripcion, datos], ['png-real', 'una factura', undefined]);
  await rm(join(archivo, '..'), { recursive: true, force: true });
}

test('«imagen» deja el archivo en disco y no imprime los bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-img-'));
  const rutas = [];
  const s = createServer((req, res) => { rutas.push(req.url); res.writeHead(200, { 'content-type': 'application/json' }); res.end(RESPUESTA); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'k\n');
  try {
    await revisar(await correr(['imagen', A, 'F1'], { AJOLOTE_URL: `http://127.0.0.1:${s.address().port}`, AJOLOTE_CLAVE_ARCHIVO: join(dir, 'clave'), AJOLOTE_SERVIDOR: '' }));
    assert.deepEqual(rutas, [`/agente/imagen?${new URLSearchParams({ chat: A, mensaje: 'F1' })}`]);
  } finally { s.close(); await rm(dir, { recursive: true, force: true }); }
});

test('«imagen» por ssh escribe el archivo en este equipo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-ssh-'));
  await writeFile(join(dir, 'ssh'), `#!/bin/sh\ncat >/dev/null\nprintf '%s' '${RESPUESTA}'\n`);
  await chmod(join(dir, 'ssh'), 0o755);
  try { await revisar(await correr(['imagen', A, 'F1'], { PATH: `${dir}:${process.env.PATH}`, AJOLOTE_SERVIDOR: 'otro-equipo' })); }
  finally { await rm(dir, { recursive: true, force: true }); }
});
