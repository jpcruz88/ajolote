// Si Gemini no puede, las imágenes se describen con OpenRouter. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { procesarMedio } from '../src/medios.js';
import { transcribirMedios } from '../src/reportar.js';
import { crearUso } from '../src/uso-gemini.js';

const respuesta = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const deOpenRouter = () => respuesta({ choices: [{ message: { content: 'una factura' } }], usage: { prompt_tokens: 10, completion_tokens: 3, cost: 0.0004 } });
const deGemini = () => respuesta({ candidates: [{ content: { parts: [{ text: 'un plano' }] } }] });

async function con(fn, { geminiResponde = () => respuesta({}, 429) } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'or-'));
  const ruta = join(dir, 'foto.png');
  await writeFile(ruta, 'png');
  const pedidos = [];
  const fetchFn = async (url, opciones) => {
    pedidos.push({ url: String(url), cabeceras: opciones.headers, cuerpo: JSON.parse(opciones.body) });
    return String(url).includes('openrouter.ai') ? deOpenRouter() : geminiResponde();
  };
  const openrouter = { apiKey: 'clave-or', model: 'google/gemini-3.1-flash-lite' };
  const describir = (extra = {}) => procesarMedio({ tipo: 'imagen', ruta, mimetype: 'image/png', apiKey: 'clave-g', fetchFn, openrouter, ...extra });
  try { await fn({ dir, ruta, pedidos, fetchFn, openrouter, describir }); } finally { await rm(dir, { recursive: true, force: true }); }
}
const destinos = (pedidos) => pedidos.map((p) => (p.url.includes('openrouter.ai') ? 'openrouter' : 'gemini'));

test('si Gemini rechaza la imagen la describe OpenRouter, y queda guardada', () => con(async ({ ruta, pedidos, describir }) => {
  assert.equal(await describir(), 'una factura');
  assert.deepEqual(destinos(pedidos), ['gemini', 'openrouter']);
  const { url, cabeceras, cuerpo } = pedidos[1];
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(cabeceras.authorization, 'Bearer clave-or');
  assert.equal(cuerpo.model, 'google/gemini-3.1-flash-lite');
  assert.deepEqual(cuerpo.messages[0].content[1], { type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from('png').toString('base64')}` } });
  assert.equal(await readFile(`${ruta}.txt`, 'utf8'), 'una factura');
}));

test('sin clave de Gemini va directo a OpenRouter', () => con(async ({ pedidos, describir }) => {
  assert.equal(await describir({ apiKey: '' }), 'una factura');
  assert.deepEqual(destinos(pedidos), ['openrouter']);
}));

test('si el dueño puso OpenRouter antes que Gemini, se respeta', () => con(async ({ pedidos, openrouter, describir }) => {
  assert.equal(await describir({ openrouter: { ...openrouter, primero: async () => true } }), 'una factura');
  assert.deepEqual(destinos(pedidos), ['openrouter']);
}, { geminiResponde: deGemini }));

test('con Gemini funcionando no se usa OpenRouter', () => con(async ({ pedidos, describir }) => {
  assert.equal(await describir(), 'un plano');
  assert.deepEqual(destinos(pedidos), ['gemini']);
}, { geminiResponde: deGemini }));

test('los audios no van a OpenRouter; sin clave de OpenRouter falla como antes', () => con(async ({ pedidos, describir }) => {
  await assert.rejects(describir({ tipo: 'audio' }), /no se pudo procesar/);
  await assert.rejects(describir({ openrouter: { apiKey: '' } }), /no se pudo procesar/);
  assert.deepEqual(destinos(pedidos), ['gemini', 'gemini']);
}));

test('los resúmenes y el agente usan el respaldo', () => con(async ({ ruta, fetchFn, openrouter }) => {
  const mensajes = [{ tipo: 'imagen', chat: 'x', mediaId: 'F', mimetype: 'image/png' }];
  const almacen = { localizarMedio: async () => ({ ruta, mimetype: 'image/png' }) };
  await transcribirMedios({ mensajes, almacen, medios: { apiKey: 'clave-g', fetchFn, openrouter }, avanza: () => {} });
  assert.equal(mensajes[0].textoMedia, 'una factura');
}));

test('el gasto de una imagen en OpenRouter se anota como imagen', () => con(async ({ dir, fetchFn, describir }) => {
  const archivo = join(dir, 'uso.jsonl');
  await describir({ fetchFn: crearUso({ archivo }).envolver(fetchFn), apiKey: '' });
  const [r] = (await readFile(archivo, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual([r.tipo, r.costo], ['imagen', 0.0004]);
}));
