import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearIA, crearOrden } from '../src/ia.js';
import { crearUso } from '../src/uso-gemini.js';
import { crearPanel } from '../src/panel.js';
import { leerConfig } from '../src/config.js';

const gemini = (texto) => ({ candidates: [{ content: { parts: [{ text: texto }] } }] });
const compatible = (texto, usage) => ({ choices: [{ message: { content: texto } }], usage });
const res = (status, cuerpo) => ({ ok: status < 300, status, json: async () => cuerpo, clone() { return this; } });
const TODOS = { gemini: { apiKey: 'G', model: 'gm' }, deepseek: { apiKey: 'D', model: 'deepseek-flash' }, openrouter: { apiKey: 'O', model: 'or' } };

function fetchSegun(porHost, llamadas = []) {
  return async (url, opciones) => {
    llamadas.push({ url, cabeceras: opciones.headers, cuerpo: JSON.parse(opciones.body) });
    const host = ['googleapis', 'deepseek', 'openrouter'].find((h) => url.includes(h));
    return porHost[host];
  };
}

test('usa el primer proveedor del orden', async () => {
  const llamadas = [];
  const ia = crearIA({ proveedores: TODOS, orden: async () => ['deepseek', 'gemini'], fetchFn: fetchSegun({ deepseek: res(200, compatible('{"a":1}')) }, llamadas) });
  assert.deepEqual(await ia.generar({ prompt: 'responde json' }), { texto: '{"a":1}', proveedor: 'deepseek', saltados: [] });
  assert.equal(llamadas[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(llamadas[0].cabeceras.authorization, 'Bearer D');
  assert.equal(llamadas[0].cuerpo.model, 'deepseek-flash');
  assert.deepEqual(llamadas[0].cuerpo.response_format, { type: 'json_object' });
});

test('sin saldo o saturado pasa solo al siguiente y dice cuáles saltó', async () => {
  const ia = crearIA({ proveedores: TODOS, orden: async () => ['gemini', 'deepseek', 'openrouter'], fetchFn: fetchSegun({ googleapis: res(429, {}), deepseek: res(402, {}), openrouter: res(200, compatible('hola')) }) });
  assert.deepEqual(await ia.generar({ prompt: 'x' }), { texto: 'hola', proveedor: 'openrouter', saltados: ['gemini', 'deepseek'] });
});

test('el que no tiene clave no se intenta y los que faltan en el orden van al final', async () => {
  const llamadas = [];
  const ia = crearIA({ proveedores: { gemini: TODOS.gemini, openrouter: TODOS.openrouter }, orden: async () => ['deepseek'], fetchFn: fetchSegun({ googleapis: res(200, gemini('ok')) }, llamadas) });
  assert.equal((await ia.generar({ prompt: 'x' })).proveedor, 'gemini');
  assert.equal(llamadas.length, 1);
  assert.deepEqual((await ia.estado()).map((p) => [p.id, p.listo]), [['deepseek', false], ['gemini', true], ['openrouter', true]]);
});

test('si fallan todos, el error dice qué pasó con cada uno sin mostrar claves', async () => {
  const ia = crearIA({ proveedores: TODOS, fetchFn: fetchSegun({ googleapis: res(429, {}), deepseek: res(402, {}), openrouter: res(503, {}) }) });
  await assert.rejects(ia.generar({ prompt: 'x' }), (e) => e.message === 'Ningún proveedor de IA respondió: Gemini 429, DeepSeek 402, OpenRouter 503' && e.sinProveedor === true);
});

test('el orden elegido se guarda y descarta nombres que no existen', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ia-'));
  try {
    const orden = crearOrden({ archivo: join(dir, 'proveedores.json') });
    assert.deepEqual(await orden.leer(), ['gemini', 'deepseek', 'openrouter']);
    await orden.guardar(['openrouter', 'otro', 'gemini']);
    assert.deepEqual(await crearOrden({ archivo: join(dir, 'proveedores.json') }).leer(), ['openrouter', 'gemini', 'deepseek']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el gasto de DeepSeek y OpenRouter también se anota', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ia-uso-'));
  try {
    const uso = crearUso({ archivo: join(dir, 'uso.jsonl') });
    const fetchFn = uso.envolver(fetchSegun({ deepseek: res(200, compatible('a', { prompt_tokens: 1_000_000, completion_tokens: 0 })), openrouter: res(200, compatible('b', { prompt_tokens: 10, completion_tokens: 10, cost: 0.5 })) }));
    for (const id of ['deepseek', 'openrouter']) await crearIA({ proveedores: { [id]: TODOS[id] }, fetchFn }).generar({ prompt: 'x' });
    const { mes } = await uso.resumen();
    assert.equal(mes.llamadas, 2);
    assert.ok(Math.abs(mes.costo - 0.8) < 1e-9); // 0.30 de lista de DeepSeek + 0.50 que informa OpenRouter
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el panel lee y cambia el orden, y la configuración toma las claves opcionales', async () => {
  const guardado = [];
  const panel = crearPanel({ almacen: {}, ia: { estado: async () => [{ id: 'gemini' }] }, ordenIA: { guardar: async (o) => guardado.push(o) } });
  assert.deepEqual(await panel({ metodo: 'GET', ruta: '/ia' }), { estado: 200, cuerpo: { proveedores: [{ id: 'gemini' }] } });
  assert.equal((await panel({ metodo: 'POST', ruta: '/ia', cuerpo: { orden: 'x' } })).estado, 400);
  assert.equal((await panel({ metodo: 'POST', ruta: '/ia', cuerpo: { orden: ['deepseek'] } })).estado, 200);
  assert.deepEqual(guardado, [['deepseek']]);
  const base = { SECRETO_WEBHOOK: 's', GEMINI_API_KEY: 'g', EVOLUTION_API_URL: 'u', EVOLUTION_API_KEY: 'k', EVOLUTION_INSTANCE: 'i' };
  assert.deepEqual(Object.keys(leerConfig(base).ia), ['gemini']);
  const { ia } = leerConfig({ ...base, DEEPSEEK_API_KEY: 'd', OPENROUTER_API_KEY: 'o' });
  assert.equal(ia.deepseek.model, 'deepseek-flash');
  assert.equal(ia.openrouter.model, 'deepseek/deepseek-v4.1-flash');
});
