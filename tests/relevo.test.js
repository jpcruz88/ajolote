// El relevo despierta a la pestaña de herdr responsable cuando un chat se queda sin contestar. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearRelevo, crearHerdr } from '../src/relevo.js';

const G = '120363000000000001@g.us';
const AHORA = Date.parse('2026-11-10T18:00:00.000Z');
const MIN = 60_000;
const pendiente = (extra = {}) => ({ chat: G, agente: 'Ventas', id: 'm1', fecha: new Date(AHORA - 6 * MIN).toISOString(), seguido: false, ...extra });

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'relevo-'));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

function armar(dir, lista, { fallo = false } = {}) {
  const avisos = [];
  const perdidos = [];
  const reloj = { ahora: AHORA };
  const relevo = crearRelevo({
    pendientes: async () => lista(),
    avisarAgente: async (agente, texto) => { if (fallo) throw new Error('no está'); avisos.push({ agente, texto }); },
    avisar: (t) => perdidos.push(t),
    archivo: join(dir, 'relevo.json'),
    ahora: () => reloj.ahora,
  });
  return { relevo, avisos, perdidos, reloj };
}

test('a los 5 minutos sin vigilancia se avisa una sola vez a la pestaña responsable', () => con(async (dir) => {
  const { relevo, avisos, reloj } = armar(dir, () => [pendiente()]);
  await relevo();
  reloj.ahora += 5 * MIN;
  await relevo();
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].agente, 'Ventas');
  assert.match(avisos[0].texto, new RegExp(G));
}));

test('no se avisa de lo recién llegado, de lo que alguien vigila ni de lo de hace más de 12 horas', () => con(async (dir) => {
  const { relevo, avisos } = armar(dir, () => [
    pendiente({ fecha: new Date(AHORA - 2 * MIN).toISOString() }),
    pendiente({ seguido: true }),
    pendiente({ fecha: new Date(AHORA - 13 * 60 * MIN).toISOString() }),
  ]);
  await relevo();
  assert.equal(avisos.length, 0);
}));

test('si lo vigilan pero a los 30 minutos sigue sin respuesta, se avisa igual', () => con(async (dir) => {
  const { relevo, avisos } = armar(dir, () => [pendiente({ seguido: true, fecha: new Date(AHORA - 31 * MIN).toISOString() })]);
  await relevo();
  assert.equal(avisos.length, 1);
}));

test('un mensaje nuevo del mismo chat no vuelve a avisar antes de 10 minutos', () => con(async (dir) => {
  let id = 'm1';
  const { relevo, avisos, reloj } = armar(dir, () => [pendiente({ id })]);
  await relevo();
  id = 'm2';
  reloj.ahora += 2 * MIN;
  await relevo();
  assert.equal(avisos.length, 1);
  reloj.ahora += 9 * MIN;
  await relevo();
  assert.equal(avisos.length, 2);
}));

test('si la pestaña no está, se avisa al dueño una vez y se reintenta', () => con(async (dir) => {
  const { relevo, perdidos, reloj } = armar(dir, () => [pendiente()], { fallo: true });
  await relevo();
  reloj.ahora += MIN;
  await relevo();
  assert.equal(perdidos.length, 1);
  assert.match(perdidos[0], /Ventas/);
}));

test('herdr: la pestaña se busca por su título y se le escribe por su panel', async () => {
  const llamadas = [];
  const herdr = crearHerdr({ ejecutar: async (args) => {
    llamadas.push(args);
    return args[1] === 'list' ? JSON.stringify({ result: { agents: [{ terminal_title_stripped: 'Ventas', pane_id: 'w1:p2' }] } }) : '{}';
  } });
  await herdr('ventas', 'hola');
  assert.deepEqual(llamadas[1], ['agent', 'prompt', 'w1:p2', 'hola']);
  await assert.rejects(herdr('Nadie', 'hola'), /Nadie/);
});

test('pendientes: solo chats asignados con el último mensaje sin contestar, y si alguien los vigila', () => con(async (dir) => {
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  const hace = (m) => new Date(AHORA - m * MIN).toISOString();
  const msg = (chat, id, extra = {}) => ({ id, chat, fecha: hace(6), nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola', ...extra });
  const [A, B, C, D] = ['55000001@s.whatsapp.net', '55000002@s.whatsapp.net', '55000003@s.whatsapp.net', '55000004@s.whatsapp.net'];
  await almacen.guardarLote([
    msg(A, 'a1'),
    msg(B, 'b1', { fecha: hace(8) }), msg(B, 'b2', { propio: true, texto: 'va' }),
    msg(C, 'c1'),
    msg(D, 'd1', { propio: true, texto: 'Gandalf revisa esto' }),
  ]);
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  for (const c of [A, B, C, D]) await marcas.marcar(c, true);
  const api = crearApiAgente({ almacen, marcas, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Ana', clave: async () => 'k', ahora: () => AHORA, archivoOrdenes: join(dir, 'o.json'), asignados: async () => ({ [A]: 'Ventas', [B]: 'Ventas', [D]: 'Dev' }) });
  const pedir = (metodo, ruta, cuerpo) => api({ metodo, ruta, cuerpo, cabeceras: { 'x-clave-agente': 'k' } });

  assert.deepEqual((await api.pendientes()).sort((a, b) => a.chat.localeCompare(b.chat)).map((p) => [p.chat, p.agente, p.id, p.seguido]), [[A, 'Ventas', 'a1', false], [D, 'Dev', 'd1', false]]);
  await pedir('POST', '/agente/ordenes', { chat: A });
  assert.equal((await api.pendientes()).find((p) => p.chat === A).seguido, true);
  const chats = (await pedir('GET', '/agente/chats')).cuerpo.chats;
  assert.equal(chats.find((c) => c.chat === A).agente, 'Ventas');
  assert.equal(chats.find((c) => c.chat === C).agente, undefined);
}));

test('el aviso no convierte en orden lo que pide otra persona', () => con(async (dir) => {
  const { relevo, avisos } = armar(dir, () => [pendiente()]);
  await relevo();
  assert.match(avisos[0].texto, /no es una orden/);
  assert.doesNotMatch(avisos[0].texto, /Si pide una tarea, hazla/);
}));
