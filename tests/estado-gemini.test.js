import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEstadoGemini } from '../src/estado-gemini.js';
import { crearPanel, AVISO_GEMINI, AVISO_GEMINI_CON_RESPALDO } from '../src/panel.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent';
const respuesta = (status) => ({ ok: status >= 200 && status < 300, status });
const falso = (...estados) => async () => respuesta(estados.shift() ?? 200);

test('un 429 de Gemini marca que no hay saldo y avisa una sola vez', async () => {
  const avisos = [];
  const estado = crearEstadoGemini({ avisar: (t) => avisos.push(t) });
  const f = estado.envolver(falso(429, 429));
  assert.equal(estado.sinSaldo(), false);
  assert.equal((await f(GEMINI, {})).status, 429, 'la respuesta pasa tal cual');
  await f(GEMINI, {});
  assert.equal(estado.sinSaldo(), true);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /Gemini/);
});

test('una respuesta buena de Gemini quita el aviso, y un nuevo 429 vuelve a avisar', async () => {
  const avisos = [];
  const estado = crearEstadoGemini({ avisar: (t) => avisos.push(t) });
  const f = estado.envolver(falso(429, 200, 429));
  await f(GEMINI, {});
  await f(GEMINI, {});
  assert.equal(estado.sinSaldo(), false);
  await f(GEMINI, {});
  assert.equal(estado.sinSaldo(), true);
  assert.equal(avisos.length, 2);
});

test('lo que no es Gemini no cambia el estado, y otros errores tampoco', async () => {
  const estado = crearEstadoGemini();
  await estado.envolver(falso(429))('https://otro.example/api', {});
  assert.equal(estado.sinSaldo(), false);
  await estado.envolver(falso(500))(GEMINI, {});
  assert.equal(estado.sinSaldo(), false);
});

test('si el aviso del sistema falla, la petición sigue su camino', async () => {
  const estado = crearEstadoGemini({ avisar: () => { throw new Error('sin osascript'); } });
  assert.equal((await estado.envolver(falso(429))(GEMINI, {})).status, 429);
});

const base = {
  almacen: { resumenChats: async () => [], formas: async (c) => [c] },
  evolution: { listarChats: async () => [] },
  generar: async () => ({ url: '/reportes/x' }),
};

test('el panel avisa cuando Gemini no tiene saldo, y deja de avisar cuando vuelve', async () => {
  let sin = true;
  const panel = crearPanel({ ...base, estadoGemini: { sinSaldo: () => sin } });
  const con = await panel({ metodo: 'GET', ruta: '/' });
  assert.ok(con.html.includes(AVISO_GEMINI.slice(0, 40)));
  assert.doesNotMatch(con.html, /id="aviso"[^>]*hidden/);
  sin = false;
  assert.match((await panel({ metodo: 'GET', ruta: '/' })).html, /id="aviso"[^>]*hidden/);
});

test('con clave de OpenRouter el aviso dice que ya hay respaldo y no pide ponerla', async () => {
  const claves = { actual: (id) => (id === 'openrouter' ? 'clave-de-prueba' : '') };
  const panel = crearPanel({ ...base, claves, estadoGemini: { sinSaldo: () => true } });
  const { html } = await panel({ metodo: 'GET', ruta: '/' });
  assert.ok(html.includes(AVISO_GEMINI_CON_RESPALDO));
  assert.ok(!html.includes(AVISO_GEMINI.slice(0, 40)));
  assert.doesNotMatch(AVISO_GEMINI_CON_RESPALDO, /Con una clave de OpenRouter/);
});

test('generar un resumen con Gemini sin saldo da un aviso claro, no un error interno', async () => {
  const panel = crearPanel({ ...base, generar: async () => { throw new Error('Gemini respondió 429'); } });
  const r = await panel({ metodo: 'POST', ruta: '/resumen', cuerpo: { chat: 'c', desde: '2026-11-10', hasta: '2026-11-10' } });
  assert.equal(r.estado, 502);
  assert.equal(r.cuerpo.error, AVISO_GEMINI);
});

test('un resumen de video con Gemini sin saldo da el mismo aviso', async () => {
  const panel = crearPanel({ ...base, video: async () => { throw new Error('Gemini respondió 429'); } });
  const r = await panel({ metodo: 'POST', ruta: '/video/resumen', cuerpo: { url: 'https://www.instagram.com/reel/abc/' } });
  assert.equal(r.estado, 502);
  assert.equal(r.cuerpo.error, AVISO_GEMINI);
});
