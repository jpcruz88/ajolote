// La puerta del agente: solo ve los chats marcados y no puede enviar. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente, leerClaveAgente } from '../src/api-agente.js';
import { crearRouter } from '../src/servidor.js';

const A = '55000001@s.whatsapp.net';
const B = '55000002@s.whatsapp.net';
const msg = (chat, id, extra = {}) => ({ id, chat, fecha: `2026-11-10T12:00:${id.padStart(2, '0')}.000Z`, nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola', ...extra });

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'agente-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  await almacen.guardarLote([
    msg(A, '1', { texto: '¿Cuándo sale la versión?' }),
    msg(A, '2', { propio: true, texto: 'el viernes, va' }),
    msg(A, '3', { texto: 'Perfecto, mándame el reporte' }),
    msg(B, '4', { texto: 'secreto de otro chat: reporte' }),
  ]);
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  await marcas.marcar(A, true);
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const api = crearApiAgente({ almacen, marcas, borradores, nombreDe: async () => 'Ana', clave: async () => 'clave-buena' });
  const pedir = (metodo, ruta, { consulta = '', cuerpo, clave = 'clave-buena' } = {}) => api({ metodo, ruta, consulta, cuerpo, cabeceras: { 'x-clave-agente': clave } });
  try { await fn({ dir, almacen, marcas, borradores, pedir }); } finally { await rm(dir, { recursive: true, force: true }); }
}
const q = (chat, extra = {}) => new URLSearchParams({ chat, ...extra }).toString();

test('sin la clave correcta no responde nada', () => con(async ({ pedir }) => {
  for (const clave of ['', 'mala', undefined]) assert.equal((await pedir('GET', '/agente/chats', { clave: clave ?? '' })).estado, 401);
}));

test('lista solo los chats marcados y dice cuáles esperan respuesta', () => con(async ({ pedir }) => {
  const r = await pedir('GET', '/agente/chats');
  assert.deepEqual(r.cuerpo.chats.map((c) => [c.chat, c.nombre, c.pendiente, c.borrador, c.total]), [[A, 'Ana', true, false, 3]]);
}));

test('un chat sin marcar, oculto o eliminado no existe para el agente', () => con(async ({ almacen, pedir }) => {
  for (const ruta of ['/agente/chat', '/agente/estilo']) assert.equal((await pedir('GET', ruta, { consulta: q(B) })).estado, 404);
  assert.equal((await pedir('POST', '/agente/borrador', { cuerpo: { chat: B, texto: 'x' } })).estado, 404);
  await almacen.ocultar(A, 'Ana');
  assert.equal((await pedir('GET', '/agente/chat', { consulta: q(A) })).estado, 404);
  assert.deepEqual((await pedir('GET', '/agente/chats')).cuerpo.chats, []);
}));

test('lee la conversación sin datos internos y busca solo en los marcados', () => con(async ({ pedir }) => {
  const r = await pedir('GET', '/agente/chat', { consulta: q(A, { n: '2' }) });
  assert.deepEqual(r.cuerpo.mensajes.map((m) => [m.quien, m.texto]), [['Yo', 'el viernes, va'], ['Ana', 'Perfecto, mándame el reporte']]);
  assert.deepEqual(Object.keys(r.cuerpo.mensajes[0]).sort(), ['fecha', 'quien', 'texto', 'tipo']);
  const b = await pedir('GET', '/agente/buscar', { consulta: 'q=REPORTE' });
  assert.deepEqual(b.cuerpo.resultados.map((x) => x.chat), [A]);
}));

test('el estilo trae lo que el dueño contestó y lo que corrigió', () => con(async ({ borradores, pedir }) => {
  const x = await borradores.proponer({ chat: A, texto: 'Claro, con gusto' });
  await borradores.tomar(x.id);
  await borradores.enviado(x.id, 'va');
  const r = await pedir('GET', '/agente/estilo', { consulta: q(A) });
  assert.deepEqual(r.cuerpo.ejemplos, [{ antes: '¿Cuándo sale la versión?', respuesta: 'el viernes, va' }]);
  assert.deepEqual(r.cuerpo.correcciones, [{ original: 'Claro, con gusto', texto: 'va' }]);
}));

test('deja un borrador; no existe ninguna ruta para enviar', () => con(async ({ borradores, pedir }) => {
  const r = await pedir('POST', '/agente/borrador', { cuerpo: { chat: A, texto: 'hoy te lo mando', motivo: 'pide reporte' } });
  assert.equal(r.estado, 200);
  assert.equal((await borradores.pendientes())[0].texto, 'hoy te lo mando');
  assert.equal((await pedir('POST', '/agente/borrador', { cuerpo: { chat: A, texto: '' } })).estado, 400);
  for (const ruta of ['/agente/enviar', '/enviar']) assert.equal((await pedir('POST', ruta, { cuerpo: { chat: A, texto: 'x' } })).estado, 404);
}));

test('la clave se crea sola, 0600, y no cambia', () => con(async ({ dir }) => {
  const archivo = join(dir, 'clave-agente');
  const uno = await leerClaveAgente(archivo);
  assert.match(uno, /^[0-9a-f]{64}$/);
  assert.equal(await leerClaveAgente(archivo), uno);
  assert.equal((await stat(archivo)).mode & 0o777, 0o600);
}));

test('el router manda /agente/… a su puerta, salvo la marca, que es del panel', async () => {
  const enrutar = crearRouter({ hosts: ['h'], panel: async () => ({ estado: 200, cuerpo: 'panel' }), agente: async () => ({ estado: 200, cuerpo: 'agente' }) });
  const pedir = (ruta, metodo = 'GET') => enrutar({ metodo, ruta, cabeceras: { host: 'h', 'content-type': 'application/json' } });
  assert.equal((await pedir('/agente/chats')).cuerpo, 'agente');
  assert.equal((await pedir('/agente/marca', 'POST')).cuerpo, 'panel');
});
