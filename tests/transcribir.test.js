import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { Vigilados } from '../src/vigilados.js';
import { crearTranscripcion } from '../src/transcribir.js';
import { renderConversacion } from '../src/conversacion.js';

const CHAT = '55000001@s.whatsapp.net';
const audio = { id: 'AUD1', chat: CHAT, tipo: 'audio', mediaId: 'AUD1', mimetype: 'audio/ogg', fecha: '2026-11-08T18:40:00.000Z', propio: false, autor: CHAT, nombre: 'Ana' };

function fakeFetch(texto, estado = 200) {
  const llamadas = [];
  const fn = async (url, opts) => {
    llamadas.push({ url, opts });
    return { ok: estado === 200, status: estado, json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }), text: async () => 'x' };
  };
  fn.llamadas = llamadas;
  return fn;
}

async function entorno(fn, { vigilar = true, conArchivo = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'transcribir-'));
  try {
    const vigilados = new Vigilados({ archivo: join(dir, 'vigilados.json') });
    const almacen = new Almacen({ dir, vigilados });
    if (vigilar) await vigilados.activar(CHAT);
    await almacen.guardar(audio);
    if (conArchivo) await almacen.guardarMedio({ chat: CHAT, mediaId: 'AUD1', mimetype: 'audio/ogg', buffer: Buffer.from('ogg') });
    await fn({ almacen, vigilados, dir });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('transcribir un audio guardado devuelve el texto y lo deja en caché', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const f = fakeFetch('Necesito la cotización');
    const transcribir = crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'K', model: 'm', fetchFn: f } });
    const r = await transcribir({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(r.estado, 200);
    assert.equal(r.cuerpo.texto, 'Necesito la cotización');
    assert.equal(await almacen.leerTranscripcion({ mediaId: 'AUD1', mimetype: 'audio/ogg' }), 'Necesito la cotización');
    await transcribir({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(f.llamadas.length, 1, 'la segunda vez sale de la caché, sin llamar a Gemini');
  });
});

test('transcribir rechaza chats no vigilados antes de leer nada', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const f = fakeFetch('x');
    const r = await crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'K', fetchFn: f } })({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(r.estado, 403);
    assert.equal(f.llamadas.length, 0);
  }, { vigilar: false });
});

test('transcribir pide el chat y el mensaje, y solo acepta audios que existan', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const t = crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'K', fetchFn: fakeFetch('x') } });
    assert.equal((await t({ cuerpo: {} })).estado, 400);
    assert.equal((await t({ cuerpo: { chat: CHAT, id: 'NO' } })).estado, 404);
  });
});

test('transcribir sin el archivo del audio dice 409 y no llama a Gemini', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const f = fakeFetch('x');
    const r = await crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'K', fetchFn: f } })({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(r.estado, 409);
    assert.equal(f.llamadas.length, 0);
  }, { conArchivo: false });
});

test('si Gemini falla, el aviso es claro y no revela la clave ni el motivo interno', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const r = await crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'CLAVE-SECRETA', fetchFn: fakeFetch('x', 500) } })({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(r.estado, 502);
    assert.match(r.cuerpo.error, /transcrib/i);
    assert.doesNotMatch(JSON.stringify(r), /CLAVE-SECRETA/);
  });
});

test('la conversación ofrece Transcribir en un audio guardado sin transcripción', () => {
  const m = { ...audio, urlMedio: '/medios/AUD1', fecha: audio.fecha, hora: '18:40' };
  const sin = renderConversacion({ chat: CHAT, mensajes: [m], total: 1, pagina: 1, totalPaginas: 1 });
  assert.match(sin, /<button type="button" class="transcribir[^"]*"/);
  const con = renderConversacion({ chat: CHAT, mensajes: [{ ...m, transcripcion: 'hola' }], total: 1, pagina: 1, totalPaginas: 1 });
  assert.doesNotMatch(con, /class="transcribir/);
  assert.match(con, /Transcripción<\/strong> hola/);
});

test('POST /medios/transcribir llega al manejador de transcripción', async () => {
  const { crearRouter } = await import('../src/servidor.js');
  const recibido = [];
  const enrutar = crearRouter({
    webhook: async () => ({ estado: 200, cuerpo: {} }),
    panel: async () => ({ estado: 200, html: '' }),
    transcribir: async (p) => { recibido.push(p.cuerpo); return { estado: 200, cuerpo: { texto: 'ok' } }; },
    hosts: ['127.0.0.1:3100'],
  });
  const r = await enrutar({ metodo: 'POST', ruta: '/medios/transcribir', cabeceras: { host: '127.0.0.1:3100', 'content-type': 'application/json' }, cuerpo: { chat: 'c', id: 'i' } });
  assert.equal(r.estado, 200);
  assert.deepEqual(recibido, [{ chat: 'c', id: 'i' }]);
});

test('si Gemini responde 429, el aviso habla del tope de uso de Gemini', async () => {
  await entorno(async ({ almacen, vigilados }) => {
    const r = await crearTranscripcion({ almacen, vigilados, medios: { apiKey: 'K', fetchFn: fakeFetch('x', 429) } })({ cuerpo: { chat: CHAT, id: 'AUD1' } });
    assert.equal(r.estado, 502);
    assert.match(r.cuerpo.error, /tope|límite|cuota/i);
  });
});
