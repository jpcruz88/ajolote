import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearConversaciones, MAX_CONVERSACIONES } from '../src/conversaciones.js';
import { crearPanel } from '../src/panel.js';

const conCarpeta = async (fn) => { const dir = await mkdtemp(join(tmpdir(), 'conv-')); try { await fn(join(dir, 'conversaciones.json')); } finally { await rm(dir, { recursive: true, force: true }); } };
const reloj = () => { let t = Date.parse('2026-12-20T10:00:00Z'); return () => new Date((t += 60000)); };
const F = [{ nombre: 'Ana', fecha: '2026-12-14 08:19', url: '/conversacion?chat=x', texto: 'ok' }];

test('guarda las preguntas de una conversación, con título de la primera, y sobrevive al reinicio', () => conCarpeta(async (archivo) => {
  const c = crearConversaciones({ archivo, ahora: reloj() });
  const a = await c.agregar({ pregunta: '¿en cuánto quedó la cotización de la imprenta de Beto para el catálogo de otoño que mandamos?', respuesta: '500 pesos', fuentes: F });
  await c.agregar({ id: a.id, pregunta: '¿y para cuándo?', respuesta: 'el lunes', fuentes: [] });
  const leida = await crearConversaciones({ archivo }).obtener(a.id);
  assert.equal(leida.mensajes.length, 2);
  assert.deepEqual(leida.mensajes[0], { pregunta: '¿en cuánto quedó la cotización de la imprenta de Beto para el catálogo de otoño que mandamos?', respuesta: '500 pesos', fuentes: F });
  assert.ok(leida.titulo.length <= 61 && leida.titulo.startsWith('¿en cuánto quedó'));
  assert.equal((await stat(archivo)).mode & 0o777, 0o600);
}));

test('lista primero la más reciente y borrar quita solo esa', () => conCarpeta(async (archivo) => {
  const c = crearConversaciones({ archivo, ahora: reloj() });
  const uno = await c.agregar({ pregunta: 'uno', respuesta: 'r', fuentes: [] });
  const dos = await c.agregar({ pregunta: 'dos', respuesta: 'r', fuentes: [] });
  await c.agregar({ id: uno.id, pregunta: 'otra', respuesta: 'r', fuentes: [] });
  assert.deepEqual((await c.listar()).map((x) => [x.titulo, x.total]), [['uno', 2], ['dos', 1]]);
  await c.borrar(uno.id);
  assert.deepEqual((await c.listar()).map((x) => x.id), [dos.id]);
  assert.equal(await c.obtener(uno.id), null);
}));

test('conserva solo las conversaciones más recientes', () => conCarpeta(async (archivo) => {
  const c = crearConversaciones({ archivo, ahora: reloj() });
  for (let i = 0; i < MAX_CONVERSACIONES + 3; i++) await c.agregar({ pregunta: `p${i}`, respuesta: 'r', fuentes: [] });
  const lista = await c.listar();
  assert.equal(lista.length, MAX_CONVERSACIONES);
  assert.equal(lista[0].titulo, `p${MAX_CONVERSACIONES + 2}`);
}));

test('el panel guarda cada pregunta, reusa el historial guardado y no se fía del que manda la página', () => conCarpeta(async (archivo) => {
  const conversaciones = crearConversaciones({ archivo, ahora: reloj() });
  const vistos = [];
  const panel = crearPanel({ almacen: {}, conversaciones, preguntar: async ({ pregunta, historial }) => { vistos.push(historial); return { respuesta: `r:${pregunta}`, fuentes: F }; } });
  const pedir = (cuerpo) => panel({ metodo: 'POST', ruta: '/preguntar', cuerpo });
  const a = await pedir({ pregunta: 'primera' });
  assert.equal(a.estado, 200);
  assert.ok(a.cuerpo.id);
  const b = await pedir({ pregunta: 'segunda', id: a.cuerpo.id, historial: [{ pregunta: 'falsa', respuesta: 'falsa' }] });
  assert.equal(b.cuerpo.id, a.cuerpo.id);
  assert.deepEqual(vistos[0], []);
  assert.deepEqual(vistos[1], [{ pregunta: 'primera', respuesta: 'r:primera' }]);
  assert.equal((await pedir({ pregunta: 'x', id: 'no-existe' })).estado, 404);
  const lista = await panel({ metodo: 'GET', ruta: '/preguntar/conversaciones' });
  assert.deepEqual(lista.cuerpo.conversaciones.map((x) => [x.titulo, x.total]), [['primera', 2]]);
  const una = await panel({ metodo: 'GET', ruta: '/preguntar/conversacion', consulta: `id=${a.cuerpo.id}` });
  assert.equal(una.cuerpo.mensajes[1].respuesta, 'r:segunda');
  assert.equal((await panel({ metodo: 'GET', ruta: '/preguntar/conversacion', consulta: 'id=nada' })).estado, 404);
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar/borrar', cuerpo: { id: a.cuerpo.id } })).estado, 200);
  assert.deepEqual((await panel({ metodo: 'GET', ruta: '/preguntar/conversaciones' })).cuerpo.conversaciones, []);
}));

test('si la IA falla no se guarda nada', () => conCarpeta(async (archivo) => {
  const conversaciones = crearConversaciones({ archivo });
  const panel = crearPanel({ almacen: {}, conversaciones, preguntar: async () => { throw Object.assign(new Error('Ningún proveedor'), { sinProveedor: true }); } });
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar', cuerpo: { pregunta: 'x' } })).estado, 502);
  assert.deepEqual(await conversaciones.listar(), []);
}));
