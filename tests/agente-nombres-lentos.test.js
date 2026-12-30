// Si Evolution tarda en dar los nombres, el agente responde igual, con el nombre de respaldo. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';

const A = '55000001@s.whatsapp.net';
const B = '55000002@s.whatsapp.net';

test('los nombres lentos no frenan ni la lista ni las órdenes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lentos-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const msg = (id, chat) => ({ id, chat, fecha: new Date().toISOString(), nombre: 'Yo', propio: true, tipo: 'texto', texto: '@Gandalf revisa' });
    await almacen.guardarLote([msg('1', A), msg('2', B)]);
    const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
    await marcas.marcar(A, true);
    await marcas.marcar(B, true);
    const nunca = () => new Promise(() => {});
    let reloj = Date.now() - 61_000;
    const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: { porChat: async () => null }, nombres: nunca, nombreDe: nunca, esperaNombresMs: 100, clave: async () => 'k', ahora: () => reloj, archivoOrdenes: join(dir, 'o.json') });
    reloj = Date.now();
    const pedir = (metodo, ruta) => api({ metodo, ruta, cabeceras: { 'x-clave-agente': 'k' } });
    const inicio = Date.now();
    const chats = await pedir('GET', '/agente/chats');
    const ordenes = await pedir('POST', '/agente/ordenes');
    assert.equal(chats.cuerpo.chats.length, 2);
    assert.equal(ordenes.cuerpo.ordenes.length, 2);
    assert.ok(chats.cuerpo.chats.every((c) => c.nombre));
    assert.ok(Date.now() - inicio < 1500, 'responde sin esperar a los nombres');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
