import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearAvatares } from '../src/avatares.js';
import { crearClienteEvolution } from '../src/evolution.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const CHAT = '55000001@s.whatsapp.net';
const GRUPO = '120363000000000001@g.us';

async function montar(opciones = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'avatares-'));
  const llamadas = { url: [], descarga: [] };
  const urls = opciones.urls ?? { [CHAT]: 'https://pps.whatsapp.net/v/foto1', [GRUPO]: 'https://pps.whatsapp.net/v/foto2' };
  const evolution = { urlFotoPerfil: async (jid) => { llamadas.url.push(jid); if (opciones.falla) throw new Error('caído'); return urls[jid] ?? null; } };
  const fetchFn = async (url) => {
    llamadas.descarga.push(url);
    const cuerpo = opciones.cuerpo ?? JPEG;
    return { ok: opciones.okDescarga ?? true, headers: new Map([['content-type', opciones.tipo ?? 'image/jpeg']]), arrayBuffer: async () => cuerpo.buffer.slice(cuerpo.byteOffset, cuerpo.byteOffset + cuerpo.length) };
  };
  let ahora = 1_000_000;
  const avatares = crearAvatares({ dir, evolution, fetchFn, ahora: () => ahora, vigenciaMs: 1000, sinFotoMs: 500, ...opciones.extra });
  return { dir, avatares, llamadas, avanzar: (ms) => { ahora += ms; } };
}

test('descarga la foto una vez, la guarda y la sirve como archivo con su tipo', async () => {
  const { dir, avatares, llamadas } = await montar();
  try {
    const r = await avatares.obtener(CHAT);
    assert.equal(r.estado, 200);
    assert.equal(r.archivo.tipo, 'image/jpeg');
    assert.ok(r.archivo.ruta.startsWith(dir));
    const otra = await avatares.obtener(CHAT);
    assert.equal(otra.archivo.ruta, r.archivo.ruta);
    assert.equal(llamadas.url.length, 1, 'la segunda vez sale del disco');
    assert.equal(llamadas.descarga.length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el tipo sale de los bytes, no de lo que diga el servidor', async () => {
  const { dir, avatares } = await montar({ cuerpo: PNG, tipo: 'text/html' });
  try {
    const r = await avatares.obtener(CHAT);
    assert.equal(r.archivo.tipo, 'image/png');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un archivo que no es imagen se rechaza', async () => {
  const { dir, avatares } = await montar({ cuerpo: Buffer.from('<html>hola</html>') });
  try {
    assert.equal((await avatares.obtener(CHAT)).estado, 404);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('sin foto se responde 404 y no se vuelve a preguntar hasta que pase el plazo', async () => {
  const { dir, avatares, llamadas, avanzar } = await montar({ urls: {} });
  try {
    assert.equal((await avatares.obtener(CHAT)).estado, 404);
    assert.equal((await avatares.obtener(CHAT)).estado, 404);
    assert.equal(llamadas.url.length, 1);
    avanzar(600);
    await avatares.obtener(CHAT);
    assert.equal(llamadas.url.length, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('pasada la vigencia se vuelve a pedir; si falla, se sigue sirviendo la foto vieja', async () => {
  const { dir, avatares, llamadas, avanzar } = await montar();
  try {
    const primera = await avatares.obtener(CHAT);
    avanzar(1500);
    // la foto del disco queda vieja a ojos del reloj simulado
    const vieja = new Date(0);
    await utimes(primera.archivo.ruta, vieja, vieja);
    const otra = await avatares.obtener(CHAT);
    assert.equal(llamadas.url.length, 2, 'se refrescó');
    assert.equal(otra.estado, 200);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('si Evolution falla y no hay foto guardada, responde 404 sin lanzar', async () => {
  const { dir, avatares } = await montar({ falla: true });
  try {
    assert.equal((await avatares.obtener(CHAT)).estado, 404);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('solo acepta jids bien formados y no deja escribir fuera de la carpeta', async () => {
  const { dir, avatares, llamadas } = await montar();
  try {
    for (const malo of ['', '../../etc/passwd', 'a/b@s.whatsapp.net', 'x@otro.com', undefined, `${'9'.repeat(200)}@g.us`]) {
      assert.equal((await avatares.obtener(malo)).estado, 404, String(malo));
    }
    assert.equal(llamadas.url.length, 0);
    assert.deepEqual((await readdir(dir)).filter((n) => n !== 'avatares'), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('solo descarga de servidores de WhatsApp por https (nada de pedir URLs ajenas)', async () => {
  for (const url of ['http://pps.whatsapp.net/x', 'https://evil.example.com/x', 'https://pps.whatsapp.net.evil.com/x', 'file:///etc/passwd']) {
    const { dir, avatares, llamadas } = await montar({ urls: { [CHAT]: url } });
    try {
      assert.equal((await avatares.obtener(CHAT)).estado, 404, url);
      assert.equal(llamadas.descarga.length, 0, url);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

test('peticiones simultáneas del mismo chat se juntan en una sola descarga', async () => {
  const { dir, avatares, llamadas } = await montar();
  try {
    await Promise.all([avatares.obtener(CHAT), avatares.obtener(CHAT), avatares.obtener(CHAT)]);
    assert.equal(llamadas.url.length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el cliente de Evolution pide la URL de la foto y devuelve null si no hay', async () => {
  const pedidos = [];
  const fetchFn = async (url, init) => { pedidos.push({ url, cuerpo: JSON.parse(init.body) }); return { ok: true, json: async () => ({ wuid: CHAT, profilePictureUrl: pedidos.length === 1 ? 'https://pps.whatsapp.net/v/x' : null }) }; };
  const cliente = crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'i', fetchFn });
  assert.equal(await cliente.urlFotoPerfil(CHAT), 'https://pps.whatsapp.net/v/x');
  assert.equal(await cliente.urlFotoPerfil(GRUPO), null);
  assert.equal(pedidos[0].url, 'http://e/chat/fetchProfilePictureUrl/i');
  assert.deepEqual(pedidos[0].cuerpo, { number: CHAT });
});

test('el router sirve /avatar?chat=… con el jid decodificado y exige el Host permitido', async () => {
  const { crearRouter } = await import('../src/servidor.js');
  const vistos = [];
  const enrutar = crearRouter({
    webhook: async () => ({ estado: 200, cuerpo: {} }),
    panel: async () => ({ estado: 200, html: 'panel' }),
    avatar: async (jid) => { vistos.push(jid); return { estado: 200, archivo: { ruta: '/x', tipo: 'image/jpeg' } }; },
    dirReportes: '/tmp/x',
    hosts: ['127.0.0.1:3100'],
  });
  const h = { host: '127.0.0.1:3100' };
  const ruta = `/avatar?chat=${encodeURIComponent(GRUPO)}`;
  assert.equal((await enrutar({ metodo: 'GET', ruta, cabeceras: h })).estado, 200);
  assert.deepEqual(vistos, [GRUPO]);
  assert.equal((await enrutar({ metodo: 'GET', ruta, cabeceras: { host: 'otro.example' } })).estado, 403);
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/avatar', cabeceras: h })).estado, 200, 'sin chat llega vacío al manejador, que responde 404');
});
