// El agente envía, etiqueta personas y responde citando un mensaje. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio } from '../src/envio.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearClienteEvolution } from '../src/evolution.js';

const G = '120363000000000001@g.us';
const OTRO = '120363000000000002@g.us';
const ANA = '99000001@lid';
const BETO = '99000002@lid';
const msg = (chat, id, extra = {}) => ({ id, chat, fecha: `2026-11-10T12:00:0${id.at(-1)}.000Z`, nombre: 'x', propio: false, tipo: 'texto', texto: 'hola', esGrupo: true, ...extra });
const NOMBRES = new Map([[ANA, 'Ana López'], [BETO, 'Beto']]);

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'agente-envio-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  await almacen.guardarLote([
    msg(G, 'm1', { autor: ANA, texto: '¿Sale el reporte?' }),
    msg(G, 'm2', { autor: BETO, texto: 'yo lo reviso' }),
    msg(G, 'm3', { propio: true, autor: null, texto: 'va' }),
    msg(OTRO, 'm4', { autor: ANA }),
  ]);
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  await marcas.marcar(G, true);
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const enviados = [];
  const evolution = { enviarTexto: async (chat, texto, extra) => { enviados.push({ chat, texto, ...extra }); return { key: { id: `E${enviados.length}` }, messageTimestamp: 1796000000 }; } };
  const borrados = [];
  evolution.borrarMensaje = async (clave) => { if (clave.id === 'falla') throw new Error('Evolution respondió 400'); borrados.push(clave); };
  const nombres = async () => NOMBRES;
  const envio = crearEnvio({ almacen, evolution, borradores, nombres });
  const api = crearApiAgente({ almacen, marcas, borradores, envio, nombres, nombreDe: async () => 'Equipo', clave: async () => 'k' });
  const pedir = (metodo, ruta, { consulta = '', cuerpo } = {}) => api({ metodo, ruta, consulta, cuerpo, cabeceras: { 'x-clave-agente': 'k' } });
  try { await fn({ almacen, borradores, envio, enviados, borrados, pedir }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('la conversación trae el id de cada mensaje, los nombres de la agenda y los participantes', () => con(async ({ pedir }) => {
  const r = await pedir('GET', '/agente/chat', { consulta: `chat=${encodeURIComponent(G)}` });
  assert.deepEqual(r.cuerpo.mensajes.map((m) => [m.id, m.quien]), [['m1', 'Ana López'], ['m2', 'Beto'], ['m3', 'Yo']]);
  assert.deepEqual(r.cuerpo.participantes, ['Ana López', 'Beto']);
}));

test('el agente envía y las etiquetas por nombre salen como menciones', () => con(async ({ almacen, pedir, enviados }) => {
  const r = await pedir('POST', '/agente/enviar', { cuerpo: { chat: G, texto: '@Ana López sale hoy, @beto revisa (@Ana López)' } });
  assert.equal(r.estado, 200);
  assert.deepEqual(enviados, [{ chat: G, texto: '@99000001 sale hoy, @99000002 revisa (@99000001)', menciones: ['99000001@lid', '99000002@lid'] }]);
  assert.equal((await almacen.leer({ chat: G })).at(-1).texto, '@99000001 sale hoy, @99000002 revisa (@99000001)');
}));

test('una etiqueta que no es de nadie del grupo no se envía; un correo no es etiqueta', () => con(async ({ pedir, enviados }) => {
  const r = await pedir('POST', '/agente/enviar', { cuerpo: { chat: G, texto: '@Carla ¿lo ves?' } });
  assert.equal(r.estado, 400);
  assert.match(r.cuerpo.error, /@Carla.*Ana López, Beto/);
  assert.equal(enviados.length, 0);
  assert.equal((await pedir('POST', '/agente/enviar', { cuerpo: { chat: G, texto: 'escribe a soporte@ejemplo.com' } })).estado, 200);
  assert.deepEqual(enviados, [{ chat: G, texto: 'escribe a soporte@ejemplo.com' }]);
}));

test('responde citando el mensaje; un id que no es de ese chat no se envía', () => con(async ({ pedir, enviados }) => {
  assert.equal((await pedir('POST', '/agente/enviar', { cuerpo: { chat: G, texto: 'hoy', responde: 'm1' } })).estado, 200);
  assert.deepEqual(enviados[0].cita, { key: { id: 'm1', remoteJid: G, fromMe: false, participant: ANA }, message: { conversation: '¿Sale el reporte?' } });
  assert.equal((await pedir('POST', '/agente/enviar', { cuerpo: { chat: G, texto: 'hoy', responde: 'm4' } })).estado, 400);
  assert.equal(enviados.length, 1);
}));

test('el borrador guarda la cita y las etiquetas, y salen al aprobarlo', () => con(async ({ borradores, envio, pedir, enviados }) => {
  await pedir('POST', '/agente/borrador', { cuerpo: { chat: G, texto: '@Beto gracias', responde: 'm2' } });
  const [b] = await borradores.pendientes();
  assert.equal(b.texto, '@Beto gracias');
  await envio.enviar({ id: b.id, texto: b.texto });
  assert.equal(enviados[0].texto, '@99000002 gracias');
  assert.equal(enviados[0].cita.key.id, 'm2');
}));

test('el agente solo envía a chats visibles', () => con(async ({ pedir, enviados }) => {
  assert.equal((await pedir('POST', '/agente/enviar', { cuerpo: { chat: OTRO, texto: 'x' } })).estado, 404);
  assert.equal(enviados.length, 0);
}));

test('borra para todos un mensaje propio y deja de guardarlo', () => con(async ({ almacen, pedir, borrados }) => {
  const r = await pedir('POST', '/agente/borrar', { cuerpo: { chat: G, mensaje: 'm3' } });
  assert.equal(r.estado, 200);
  assert.deepEqual(borrados, [{ id: 'm3', remoteJid: G, fromMe: true }]);
  assert.deepEqual((await almacen.leer({ chat: G })).map((m) => m.id), ['m1', 'm2']);
}));

test('no borra lo ajeno ni de un chat no visible; si WhatsApp falla, el mensaje se queda', () => con(async ({ almacen, pedir, borrados }) => {
  assert.equal((await pedir('POST', '/agente/borrar', { cuerpo: { chat: G, mensaje: 'm1' } })).estado, 400);
  assert.equal((await pedir('POST', '/agente/borrar', { cuerpo: { chat: OTRO, mensaje: 'm4' } })).estado, 404);
  await almacen.guardar(msg(G, 'falla', { propio: true, fecha: '2026-11-10T12:00:09.000Z' }));
  assert.equal((await pedir('POST', '/agente/borrar', { cuerpo: { chat: G, mensaje: 'falla' } })).estado, 502);
  assert.equal(borrados.length, 0);
  assert.equal((await almacen.leer({ chat: G })).length, 4);
}));

test('Evolution borra para todos con DELETE', async () => {
  const llamadas = [];
  const c = crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'i', fetchFn: async (url, o) => { llamadas.push([url, o.method, JSON.parse(o.body)]); return { ok: true, json: async () => ({}) }; } });
  await c.borrarMensaje({ id: 'm3', remoteJid: G, fromMe: true });
  assert.deepEqual(llamadas, [['http://e/chat/deleteMessageForEveryone/i', 'DELETE', { id: 'm3', remoteJid: G, fromMe: true }]]);
});

test('Evolution recibe mentioned y quoted', async () => {
  const cuerpos = [];
  const c = crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'i', fetchFn: async (_url, o) => { cuerpos.push(JSON.parse(o.body)); return { ok: true, json: async () => ({}) }; } });
  const cita = { key: { id: 'm1' }, message: { conversation: 'x' } };
  await c.enviarTexto(G, '@99000001 va', { menciones: [ANA], cita });
  assert.deepEqual(cuerpos, [{ number: G, text: '@99000001 va', mentioned: [ANA], quoted: cita }]);
});
