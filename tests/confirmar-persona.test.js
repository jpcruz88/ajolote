// Un chat unido solo por el nombre lo confirma el usuario desde el panel. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio } from '../src/envio.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearPanel } from '../src/panel.js';

const NUM = '55000001@s.whatsapp.net';
const LID = '99000001@lid';
const msg = (chat, id, texto) => ({ id, chat, fecha: `2026-11-10T12:00:0${id}.000Z`, nombre: 'Ana', propio: false, tipo: 'texto', texto });
const vigilados = { todos: true, esVigilado: async () => true };

async function con(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'conf-'));
  const almacen = new Almacen({ dir, vigilados });
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const evolution = { listarChats: async () => [] };
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  const envio = crearEnvio({ almacen, evolution, borradores });
  const panel = crearPanel({ almacen, evolution, borradores, envio, marcasAgente: marcas });
  const ver = async () => (await panel({ metodo: 'GET', ruta: '/chat', consulta: `chat=${encodeURIComponent(NUM)}` })).html;
  try {
    await almacen.guardarLote([msg(NUM, '1', 'desde el número'), msg(LID, '2', 'historial <unido>')]);
    await almacen.unirAlias(LID, NUM);
    await fn({ dir, almacen, panel, ver });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('el chat sin confirmar muestra los mensajes unidos y el botón para confirmarlo', () => con(async ({ ver }) => {
  const html = await ver();
  assert.match(html, /data-confirmar="55000001@s\.whatsapp\.net"[^>]*>Es la misma persona/);
  assert.match(html, /historial &lt;unido&gt;/);
  const muestra = html.slice(html.indexOf('class="por-confirmar'), html.indexOf('data-confirmar='));
  assert.doesNotMatch(muestra, /desde el número/, 'solo lo que se unió por el nombre');
  assert.doesNotMatch(html, /con su siguiente mensaje/);
}));

test('al confirmar aparecen «Visible para el agente» y «Responder», y se recuerda', () => con(async ({ dir, panel, ver }) => {
  const r = await panel({ metodo: 'POST', ruta: '/chat/confirmar', cuerpo: { chat: NUM } });
  assert.equal(r.estado, 200);
  const html = await ver();
  assert.match(html, /data-agente="55000001@s\.whatsapp\.net"/);
  assert.match(html, /<form class="form-responder"/);
  assert.doesNotMatch(html, /data-confirmar=/);
  assert.equal(await new Almacen({ dir, vigilados }).confirmado(NUM), true);
}));

test('confirmar un chat que no existe no anota nada', () => con(async ({ dir, panel }) => {
  const r = await panel({ metodo: 'POST', ruta: '/chat/confirmar', cuerpo: { chat: '55000009@s.whatsapp.net' } });
  assert.equal(r.estado, 404);
  await assert.rejects(readFile(join(dir, 'alias-confirmados.json')), { code: 'ENOENT' });
}));

test('el botón confirma el chat y recarga la pantalla', async () => {
  const guion = await readFile(new URL('../src/web/panel-lista.js', import.meta.url), 'utf8');
  const manejadores = [];
  const boton = { dataset: { confirmar: NUM }, disabled: false, parentNode: { querySelector: () => ({ textContent: '' }) } };
  const peticiones = [];
  let recargas = 0;
  vm.runInNewContext(guion, {
    window: {},
    location: { reload: () => { recargas += 1; } },
    addEventListener: () => {},
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: (_t, f) => manejadores.push(f) },
    fetch: async (url, o) => { peticiones.push([url, JSON.parse(o.body)]); return { ok: true }; },
  });
  for (const f of manejadores) await f({ target: { closest: (s) => (s.includes('data-confirmar') ? boton : null) } });
  assert.deepEqual(peticiones, [['/chat/confirmar', { chat: NUM }]]);
  assert.equal(recargas, 1);
});
