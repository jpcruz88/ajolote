// El dueño puede llamar a Gandalf en cualquier parte de un mensaje suyo, sin que el agente se conteste solo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearEnvio, crearRegistroEnvios } from '../src/envio.js';

const A = '55000001@s.whatsapp.net';
const AHORA = Date.parse('2026-11-10T18:00:00.000Z');
const hace = (minutos) => new Date(AHORA - minutos * 60_000).toISOString();
const msg = (id, texto, extra = {}) => ({ id, chat: A, fecha: hace(5), nombre: 'Yo', propio: true, tipo: 'texto', texto, ...extra });

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'invocar-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
    await marcas.marcar(A, true);
    // El registro existe desde hace una hora: de antes no se sabe quién escribió qué.
    const registro = () => crearRegistroEnvios({ archivo: join(dir, 'enviados.json'), ahora: () => AHORA - 60 * 60_000 });
    await registro().noEsDelAgente(A, msg('x', 'nada'));
    const borradores = crearBorradores({ archivo: join(dir, 'b.json') });
    const envio = crearEnvio({ almacen, borradores, registro: registro(), evolution: { enviarTexto: async () => ({ key: { id: 'S1' }, messageTimestamp: (AHORA - 60_000) / 1000 }) } });
    let reloj = AHORA - 61_000;
    const api = crearApiAgente({ almacen, marcas, borradores, envio, enviados: registro(), nombreDe: async () => 'Ana', clave: async () => 'k', ahora: () => reloj, archivoOrdenes: join(dir, 'o.json') });
    reloj = AHORA;
    const pedir = (ruta, cuerpo) => api({ metodo: 'POST', ruta, cuerpo, cabeceras: { 'x-clave-agente': 'k' } });
    await fn({ almacen, pedir });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('una mención a mitad del mensaje también es una orden, con el mensaje completo', () => con(async ({ almacen, pedir }) => {
  await almacen.guardarLote([
    msg('1', '@55000009 ya quedó. Gandalf, pásale el resumen'),
    msg('2', 'que te lo mande @gandalf.'),
    msg('3', 'mira https://example.com/gandalf/repo y Gandalfito'),
    msg('4', 'ayer Gandalf contestó bien', { fecha: hace(90) }),
    msg('5', 'Ana dice Gandalf', { propio: false, nombre: 'Ana' }),
  ]);
  const { cuerpo } = await pedir('/agente/ordenes');
  assert.deepEqual(cuerpo.ordenes.map((o) => [o.id, o.orden]), [['1', '@55000009 ya quedó. Gandalf, pásale el resumen'], ['2', 'que te lo mande @gandalf.'], ['5', 'Ana dice Gandalf']]);
  // Lo de otra persona va marcado: no es una orden del dueño.
  assert.deepEqual(cuerpo.ordenes.map((o) => [o.tercero ?? false, o.de ?? null]), [[false, null], [false, null], [true, 'Ana']]);
}));

test('de otra persona no cuenta lo anterior al registro, lo reenviado ni lo que no nombra a Gandalf', () => con(async ({ almacen, pedir }) => {
  const ajeno = (id, texto, extra = {}) => msg(id, texto, { propio: false, nombre: 'Ana', ...extra });
  await almacen.guardarLote([ajeno('1', 'Gandalf hola', { fecha: hace(90) }), ajeno('2', 'Gandalf hola', { reenviado: true }), ajeno('3', 'hola a todos')]);
  assert.deepEqual((await pedir('/agente/ordenes')).cuerpo.ordenes, []);
}));

test('lo que manda el agente nombrando a Gandalf no se le devuelve como orden', () => con(async ({ almacen, pedir }) => {
  await almacen.guardar(msg('0', 'hola', { propio: false, nombre: 'Ana' }));
  assert.equal((await pedir('/agente/enviar', { chat: A, texto: 'Claro, soy Gandalf, el asistente' })).estado, 200);
  // WhatsApp devuelve el mismo mensaje por el webhook, a veces con otro identificador.
  await almacen.guardar(msg('W1', 'Claro, soy Gandalf, el asistente'));
  assert.deepEqual((await pedir('/agente/ordenes')).cuerpo.ordenes, []);
}));
