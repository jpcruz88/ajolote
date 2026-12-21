import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearClaves } from '../src/claves.js';
import { crearIA } from '../src/ia.js';
import { crearPanel } from '../src/panel.js';
import { leerConfig } from '../src/config.js';

const CLAVE = 'sk-prueba-1234567890abcd';
const conCarpeta = async (fn) => { const dir = await mkdtemp(join(tmpdir(), 'claves-')); try { await fn(join(dir, 'claves-ia.json')); } finally { await rm(dir, { recursive: true, force: true }); } };

test('la clave puesta en el panel se guarda con permisos privados y sobrevive al reinicio', () => conCarpeta(async (archivo) => {
  const claves = crearClaves({ archivo });
  await claves.guardar('deepseek', CLAVE);
  assert.equal(claves.actual('deepseek'), CLAVE);
  assert.equal(crearClaves({ archivo }).actual('deepseek'), CLAVE);
  assert.equal((await stat(archivo)).mode & 0o777, 0o600);
}));

test('sin clave del panel se usa la del entorno; quitarla vuelve al entorno', () => conCarpeta(async (archivo) => {
  const claves = crearClaves({ archivo, entorno: { gemini: 'del-entorno-12345' } });
  assert.equal(claves.actual('gemini'), 'del-entorno-12345');
  await claves.guardar('gemini', CLAVE);
  assert.equal(claves.actual('gemini'), CLAVE);
  await claves.quitar('gemini');
  assert.equal(claves.actual('gemini'), 'del-entorno-12345');
  assert.equal(claves.actual('openrouter'), '');
}));

test('rechaza proveedores desconocidos y claves con espacios, saltos de línea o demasiado cortas', () => conCarpeta(async (archivo) => {
  const claves = crearClaves({ archivo });
  for (const [id, clave] of [['otro', CLAVE], ['gemini', 'corta'], ['gemini', 'con espacio 1234567890'], ['gemini', 'salto\r\nx-otro: 1234567890'], ['gemini', 'x'.repeat(400)], ['gemini', 42]]) {
    await assert.rejects(claves.guardar(id, clave), (e) => e.entrada === true, `${id} ${String(clave).slice(0, 12)}`);
  }
  assert.equal(claves.actual('gemini'), '');
}));

test('la IA lee la clave en cada consulta, avisa si falta y solo muestra los últimos 4 caracteres', async () => {
  let clave = '';
  const llamadas = [];
  const fetchFn = async (url, o) => { llamadas.push(o.headers.authorization); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hola' } }] }) }; };
  const ia = crearIA({ proveedores: () => ({ deepseek: { apiKey: clave, model: 'm' } }), fetchFn });
  await assert.rejects(ia.generar({ prompt: 'x' }), (e) => e.sinProveedor && /Falta una clave/.test(e.message));
  clave = CLAVE;
  assert.equal((await ia.generar({ prompt: 'x' })).proveedor, 'deepseek');
  assert.equal(llamadas[0], `Bearer ${CLAVE}`);
  const [d] = (await ia.estado()).filter((p) => p.id === 'deepseek');
  assert.equal(d.mascara, '…abcd');
  assert.ok(!JSON.stringify(await ia.estado()).includes(CLAVE));
});

test('el panel guarda y quita claves sin devolverlas jamás', () => conCarpeta(async (archivo) => {
  const claves = crearClaves({ archivo });
  const ia = crearIA({ proveedores: () => ({ gemini: { apiKey: claves.actual('gemini'), model: 'm' } }) });
  const panel = crearPanel({ almacen: {}, ia, claves });
  const pedir = (cuerpo) => panel({ metodo: 'POST', ruta: '/ia/clave', cuerpo });
  assert.equal((await pedir({ id: 'otro', clave: CLAVE })).estado, 400);
  assert.equal((await pedir({ id: 'gemini', clave: 'corta' })).estado, 400);
  const r = await pedir({ id: 'gemini', clave: CLAVE });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo.proveedores.find((p) => p.id === 'gemini').mascara, '…abcd');
  assert.ok(!JSON.stringify(r).includes(CLAVE));
  assert.ok(!JSON.stringify(await panel({ metodo: 'GET', ruta: '/ia' })).includes(CLAVE));
  assert.equal((await pedir({ id: 'gemini', clave: '' })).cuerpo.proveedores.find((p) => p.id === 'gemini').listo, false);
}));

test('GEMINI_API_KEY ya no es obligatoria: las claves se ponen en el panel', () => {
  const c = leerConfig({ SECRETO_WEBHOOK: 's', EVOLUTION_API_URL: 'u', EVOLUTION_API_KEY: 'k', EVOLUTION_INSTANCE: 'i' });
  assert.deepEqual(Object.keys(c.ia), ['gemini', 'deepseek', 'openrouter']);
  assert.equal(c.ia.deepseek.model, 'deepseek-flash');
  assert.deepEqual(c.clavesEntorno, { gemini: '', deepseek: '', openrouter: '' });
});
