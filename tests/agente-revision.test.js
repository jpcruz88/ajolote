// Hallazgos de la revisión de seguridad del envío y del agente. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio } from '../src/envio.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente, leerClaveAgente } from '../src/api-agente.js';
import { crearPanel } from '../src/panel.js';

const NUM = '55000001@s.whatsapp.net';
const LID = '99000001@lid';
const msg = (chat, id, extra = {}) => ({ id, chat, fecha: `2026-11-10T12:00:${id.padStart(2, '0')}.000Z`, nombre: 'Ana', propio: false, tipo: 'texto', texto: `t${id}`, ...extra });

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'rev-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const enviados = [];
  const evolution = { enviarTexto: async (c, t) => { enviados.push([c, t]); return { key: { id: `E${enviados.length}` }, messageTimestamp: 1796000000 }; }, listarChats: async () => [] };
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  const envio = crearEnvio({ almacen, evolution, borradores });
  const api = crearApiAgente({ almacen, marcas, borradores, nombreDe: async () => 'Ana', clave: async () => 'a'.repeat(64) });
  const agente = (ruta, consulta = '') => api({ metodo: 'GET', ruta, consulta, cabeceras: { 'x-clave-agente': 'a'.repeat(64) } });
  const panel = crearPanel({ almacen, evolution, borradores, envio, marcasAgente: marcas });
  try { await fn({ dir, almacen, borradores, envio, enviados, marcas, agente, panel, evolution }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('dos chats unidos solo por el nombre no se responden ni los ve el agente, y sus mensajes no se mezclan en disco', () => con(async ({ dir, almacen, envio, enviados, marcas, agente, panel }) => {
  await almacen.guardarLote([msg(NUM, '1'), msg(LID, '2')]);
  await almacen.unirAlias(LID, NUM); // así une el panel por nombre
  await marcas.marcar(NUM, true);
  await almacen.guardarLote([msg(LID, '3')]);
  assert.equal((await almacen.leer({ chat: NUM })).length, 3, 'en pantalla sigue unido');
  await assert.rejects(envio.enviar({ chat: LID, texto: 'x' }), { entrada: true });
  await assert.rejects(envio.enviar({ chat: NUM, texto: 'x' }), { entrada: true });
  assert.equal(enviados.length, 0);
  assert.deepEqual((await agente('/agente/chats')).cuerpo.chats, []);
  const { html } = await panel({ metodo: 'GET', ruta: '/chat', consulta: `chat=${encodeURIComponent(NUM)}` });
  assert.doesNotMatch(html, /<form class="form-responder"/);
  assert.match(html, /unió solo por el nombre/);
  // Lo que llegó tras la unión sigue en su propio archivo.
  const aparte = new Almacen({ dir: join(dir, 'no'), vigilados: almacen.vigilados });
  aparte.archivo = almacen.archivo.bind(almacen);
  assert.deepEqual((await aparte.leer({ chat: LID })).map((m) => m.id), ['2', '3']);
}));

test('cuando WhatsApp confirma que es la misma persona, ya se puede responder', () => con(async ({ dir, almacen, envio, enviados }) => {
  await almacen.guardarLote([msg(NUM, '1'), msg(LID, '2')]);
  await almacen.unirAlias(LID, NUM);
  await almacen.guardarLote([msg(LID, '3', { chatAlt: NUM })]);
  await envio.enviar({ chat: NUM, texto: 'va' });
  assert.deepEqual(enviados, [[NUM, 'va']]);
  assert.equal(await new Almacen({ dir, vigilados: almacen.vigilados }).confirmado(NUM), true, 'se recuerda');
}));

test('un fallo después de enviar no se informa como error, y repetir el mismo intento no manda otra vez', () => con(async ({ borradores, envio, enviados, almacen }) => {
  await almacen.guardarLote([msg(NUM, '1')]);
  borradores.descartarDe = async () => { throw new Error('disco lleno'); };
  await envio.enviar({ chat: NUM, texto: 'va', intento: 'i-1' });
  await assert.rejects(envio.enviar({ chat: NUM, texto: 'va', intento: 'i-1' }), { conflicto: true });
  assert.equal(enviados.length, 1);
}));

test('el borrador de un @lid sigue siendo del mismo chat cuando se conoce el número', () => con(async ({ almacen, borradores, panel, agente, marcas }) => {
  await almacen.guardarLote([msg(LID, '1')]);
  await borradores.proponer({ chat: LID, texto: 'viejo' });
  await almacen.guardarLote([msg(LID, '2', { chatAlt: NUM })]);
  await marcas.marcar(NUM, true);
  assert.equal((await agente('/agente/chats')).cuerpo.chats[0].borrador, true);
  assert.match((await panel({ metodo: 'GET', ruta: '/' })).html, /Borradores \(1\)/);
  await panel({ metodo: 'POST', ruta: '/chat/fuera', cuerpo: { chat: NUM, accion: 'ocultar' } });
  assert.deepEqual(await borradores.pendientes(), []);
}));

test('tras un reinicio a media entrega el borrador vuelve con aviso; devolver no revive uno ya reemplazado', () => con(async ({ borradores }) => {
  const a = await borradores.proponer({ chat: NUM, texto: 'a', motivo: 'm' });
  await borradores.tomar(a.id);
  await borradores.recuperar();
  const [r] = await borradores.pendientes();
  assert.equal(r.id, a.id);
  assert.match(r.motivo, /No se sabe si salió/);
  await borradores.tomar(a.id);
  const b = await borradores.proponer({ chat: NUM, texto: 'b' });
  await borradores.devolver(a.id);
  assert.deepEqual((await borradores.pendientes()).map((x) => x.id), [b.id]);
}));

test('descartar solo quita pendientes', () => con(async ({ borradores, panel }) => {
  const a = await borradores.proponer({ chat: NUM, texto: 'a' });
  await borradores.tomar(a.id);
  await borradores.enviado(a.id, 'b');
  assert.equal((await panel({ metodo: 'POST', ruta: '/borradores/descartar', cuerpo: { id: a.id } })).estado, 409);
  assert.equal((await borradores.correcciones(NUM)).length, 1);
}));

test('un archivo de clave vacío se rehace y la puerta nunca acepta una clave vacía', () => con(async ({ dir, almacen, marcas, borradores }) => {
  const archivo = join(dir, 'x', 'clave-agente');
  await mkdir(join(dir, 'x'));
  await writeFile(archivo, '');
  assert.match(await leerClaveAgente(archivo), /^[0-9a-f]{64}$/);
  const api = crearApiAgente({ almacen, marcas, borradores, nombreDe: async () => '', clave: async () => '' });
  assert.equal((await api({ metodo: 'GET', ruta: '/agente/chats', cabeceras: {} })).estado, 401);
}));

test('un chat oculto no se puede marcar para el agente', () => con(async ({ almacen, panel, marcas }) => {
  await almacen.guardarLote([msg(NUM, '1')]);
  await almacen.ocultar(NUM, 'Ana');
  assert.equal((await panel({ metodo: 'POST', ruta: '/agente/marca', cuerpo: { chat: NUM, visible: true } })).estado, 404);
  assert.equal((await marcas.leer()).size, 0);
}));

test('la portada trae el código de enviar, porque ahí se cambia de chat sin recargar', () => con(async ({ panel }) => {
  assert.match((await panel({ metodo: 'GET', ruta: '/' })).html, /window\.__responder/);
}));
