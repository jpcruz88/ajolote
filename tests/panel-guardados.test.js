import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearPanel } from '../src/panel.js';
import { crearClienteEvolution } from '../src/evolution.js';
import { crearManejador } from '../src/servidor.js';

const listo = { id: 'abc123abc123', url: 'https://ejemplo.test/a', enviado: '2026-11-10T12:00:00.000Z', nota: 'para el <bot>', estado: 'listo', visto: false, intentos: 0,
  ficha: { tipo: 'repo', titulo: '<img src=x>', queEs: 'Una cosa', paraQue: 'Algo', comandos: ['npm i "x"'], repos: [{ url: 'https://github.com/a/b', clonar: 'git clone https://github.com/a/b.git' }], sinVideo: true } };
const items = [listo,
  { id: 'bbb123abc123', url: 'https://ejemplo.test/b', enviado: listo.enviado, estado: 'error', motivo: 'La página pide iniciar sesión', intentos: 1, visto: false },
  { id: 'ccc123abc123', url: 'https://drive.google.com/d', enviado: listo.enviado, estado: 'sin-abrir', intentos: 0, visto: false }];

function montar() {
  const hechos = [];
  const guardados = {
    listar: async () => items, contar: async () => 7,
    marcarVisto: async (id, v) => { hechos.push(['visto', id, v]); return id === listo.id; },
    reintentar: async (id) => { hechos.push(['reintentar', id]); return true; },
    abrir: async (id) => { hechos.push(['abrir', id]); return true; },
    procesarPendientes: async () => { hechos.push(['procesar']); },
  };
  const panel = crearPanel({ almacen: { resumenChats: async () => [], formas: async (c) => [c] }, evolution: { listarChats: async () => [] }, guardados });
  return { panel, hechos };
}

test('la pantalla muestra cada ficha según su estado y escapa lo ajeno', async () => {
  const { html } = await montar().panel({ metodo: 'GET', ruta: '/guardados' });
  assert.ok(!html.includes('<img src=x>'));
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /para el &lt;bot&gt;/);
  assert.match(html, /git clone https:\/\/github\.com\/a\/b\.git/);
  assert.match(html, /npm i &quot;x&quot;/);
  assert.match(html, /Revísalos antes de ejecutarlos/);
  assert.match(html, /sin ver el video/i);
  assert.match(html, /La página pide iniciar sesión/);
  assert.match(html, /data-accion="reintentar"/);
  assert.match(html, /data-accion="abrir"/);
  assert.match(html, /id="g-abc123abc123"/);
  assert.match(html, /Faltan 7 por revisar/);
});

test('las acciones validan lo que llega; reintentar y abrir ponen la cola en marcha', async () => {
  const { panel, hechos } = montar();
  const accion = (cuerpo) => panel({ metodo: 'POST', ruta: '/guardados/accion', cuerpo });
  for (const malo of [{}, { id: '../x', accion: 'visto' }, { id: listo.id, accion: 'borrar' }]) assert.equal((await accion(malo)).estado, 400);
  assert.equal((await accion({ id: listo.id, accion: 'visto' })).estado, 200);
  assert.equal((await accion({ id: 'ffffffffffff', accion: 'no-visto' })).estado, 404);
  assert.equal(hechos.filter((h) => h[0] === 'procesar').length, 0);
  await accion({ id: listo.id, accion: 'abrir' });
  assert.deepEqual(hechos.slice(-2), [['abrir', listo.id], ['procesar']]);
});

test('el número propio sale de la instancia de Evolution', async () => {
  const cliente = (lista) => crearClienteEvolution({ url: 'http://e', apiKey: 'k', instancia: 'resumen', fetchFn: async () => ({ ok: true, json: async () => lista }) });
  assert.equal(await cliente([{ name: 'otra', ownerJid: '55000002@s.whatsapp.net' }, { name: 'resumen', ownerJid: '55000001@s.whatsapp.net' }]).numeroPropio(), '55000001@s.whatsapp.net');
  assert.equal(await cliente([{ name: 'otra', ownerJid: '55000002@s.whatsapp.net' }]).numeroPropio(), null);
});

test('si no se sabe cuál es el chat propio, la pantalla lo dice', async () => {
  const panel = crearPanel({ almacen: { resumenChats: async () => [], formas: async (c) => [c] }, evolution: { listarChats: async () => [] }, propio: async () => null,
    guardados: { listar: async () => [], contar: async () => 0 } });
  assert.match((await panel({ metodo: 'GET', ruta: '/guardados' })).html, /No se pudo identificar tu número/);
});

test('un mensaje propio nuevo avisa para revisar lo guardado; uno ajeno no', async () => {
  const avisos = [];
  const almacen = { resolverChat: async (m) => m.chat, guardar: async () => true };
  const manejar = crearManejador({ almacen, secreto: 'S', alGuardarPropio: (chat) => avisos.push(chat) });
  const evento = (fromMe, id) => ({ metodo: 'POST', ruta: '/webhook/evolution', cabeceras: { apikey: 'S' }, cuerpo: { event: 'messages.upsert', data: { key: { id, remoteJid: '55000001@s.whatsapp.net', fromMe }, message: { conversation: 'https://ejemplo.test' }, messageTimestamp: 1 } } });
  await manejar(evento(false, 'a'));
  await manejar(evento(true, 'b'));
  assert.deepEqual(avisos, ['55000001@s.whatsapp.net']);
});
