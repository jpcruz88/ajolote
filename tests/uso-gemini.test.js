import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearUso, costoDe } from '../src/uso-gemini.js';
import { crearPanel } from '../src/panel.js';
import { pagina, paginaAjustes } from '../src/panel-pagina.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent';
const cuerpo = (mime) => JSON.stringify({ contents: [{ parts: [{ text: 'prompt' }, ...(mime ? [{ inlineData: { mimeType: mime, data: 'AAAA' } }] : [])] }] });
const respuesta = (usageMetadata, { ok = true, status = 200 } = {}) => ({
  ok, status, clone() { return this; }, json: async () => ({ candidates: [], usageMetadata }),
});
async function conArchivo(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'uso-'));
  try { await fn(join(dir, 'uso-gemini.jsonl')); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('costoDe cobra el audio más caro que el texto y la salida (con el razonamiento) aparte', () => {
  const M = 1_000_000;
  assert.equal(costoDe({ modelo: 'gemini-3.1-flash-lite', entrada: M, entradaAudio: 0, salida: 0 }), 0.25);
  assert.equal(costoDe({ modelo: 'gemini-3.1-flash-lite', entrada: M, entradaAudio: M, salida: 0 }), 0.5);
  assert.equal(costoDe({ modelo: 'gemini-3.1-flash-lite', entrada: 0, entradaAudio: 0, salida: M }), 1.5);
  assert.ok(costoDe({ modelo: 'otro-modelo-raro', entrada: M, entradaAudio: 0, salida: 0 }) > 0, 'un modelo desconocido usa el precio base');
});

test('cada llamada buena a Gemini se registra con su tipo según lo que lleva, sin guardar contenido', async () => {
  await conArchivo(async (archivo) => {
    const uso = crearUso({ archivo });
    const meta = { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 50, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 900 }, { modality: 'TEXT', tokenCount: 100 }] };
    for (const mime of ['audio/ogg', 'image/jpeg', 'video/mp4', null]) {
      await uso.envolver(async () => respuesta(meta))(GEMINI, { body: cuerpo(mime) });
    }
    const { mes } = await uso.resumen();
    assert.deepEqual(Object.keys(mes.porTipo).sort(), ['imagen', 'resumen', 'transcripcion', 'video']);
    assert.equal(mes.llamadas, 4);
    const crudo = await readFile(archivo, 'utf8');
    assert.doesNotMatch(crudo, /prompt|AAAA/);
    const primero = JSON.parse(crudo.split('\n')[0]);
    assert.deepEqual([primero.entrada, primero.entradaAudio, primero.salida], [1000, 900, 250]);
  });
});

test('no cuenta lo que no se cobró ni lo que no es de Gemini', async () => {
  await conArchivo(async (archivo) => {
    const uso = crearUso({ archivo });
    await uso.envolver(async () => respuesta({ promptTokenCount: 5 }, { ok: false, status: 429 }))(GEMINI, { body: cuerpo(null) });
    await uso.envolver(async () => respuesta({ promptTokenCount: 5 }))('https://otro.example/x', { body: cuerpo(null) });
    await uso.envolver(async () => ({ ok: true, status: 200 }))(GEMINI, { body: cuerpo(null) }); // sin clone ni uso
    await uso.envolver(async () => respuesta(undefined))(GEMINI, { body: cuerpo(null) });
    assert.equal((await uso.resumen()).mes.llamadas, 0);
  });
});

test('el resumen separa hoy y el mes, ignora otros meses y sobrevive a un reinicio', async () => {
  await conArchivo(async (archivo) => {
    let ahora = new Date(2026, 11, 15, 10);
    const uso = crearUso({ archivo, ahora: () => ahora });
    const meta = { promptTokenCount: 1_000_000, candidatesTokenCount: 0 };
    await uso.envolver(async () => respuesta(meta))(GEMINI, { body: cuerpo(null) }); // 0.25 el 15 dic
    ahora = new Date(2026, 11, 3, 10);
    await uso.envolver(async () => respuesta(meta))(GEMINI, { body: cuerpo(null) }); // 0.25 el 3 dic
    ahora = new Date(2026, 10, 20, 10);
    await uso.envolver(async () => respuesta(meta))(GEMINI, { body: cuerpo(null) }); // noviembre
    ahora = new Date(2026, 11, 15, 18);
    const r = await crearUso({ archivo, ahora: () => ahora }).resumen();
    assert.equal(r.mes.llamadas, 2);
    assert.equal(Math.round(r.mes.costo * 100) / 100, 0.5);
    assert.equal(r.hoy.llamadas, 1);
    assert.equal(Math.round(r.hoy.costo * 100) / 100, 0.25);
    assert.equal(r.mes.porTipo.resumen.llamadas, 2);
  });
});

test('un archivo dañado o ausente da un resumen vacío, no un error', async () => {
  await conArchivo(async (archivo) => {
    assert.equal((await crearUso({ archivo }).resumen()).mes.llamadas, 0);
  });
});

test('GET /uso del panel devuelve el resumen, y vacío si no hay registro de uso', async () => {
  const base = { almacen: { resumenChats: async () => [], formas: async (c) => [c] }, evolution: { listarChats: async () => [] }, generar: async () => ({}) };
  const dato = { mes: { llamadas: 3, costo: 0.12, porTipo: {} }, hoy: { llamadas: 1, costo: 0.01 } };
  const r = await crearPanel({ ...base, uso: { resumen: async () => dato } })({ metodo: 'GET', ruta: '/uso' });
  assert.equal(r.estado, 200);
  assert.deepEqual(r.cuerpo, dato);
  const v = await crearPanel(base)({ metodo: 'GET', ruta: '/uso' });
  assert.equal(v.cuerpo.mes.llamadas, 0);
});

test('Ajustes trae el bloque de gasto y lo pide a /uso; la lista de chats ya no', () => {
  const html = paginaAjustes([], '0.0.0', false);
  assert.match(html, /<div id="uso" class="uso" role="status" data-abierto hidden>/);
  assert.ok(!pagina([], '0.0.0').includes('id="uso"'));
  assert.match(html, /fetch\('\/uso'/);
});
