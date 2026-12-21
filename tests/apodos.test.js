import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearApodos } from '../src/apodos.js';
import { crearPanel } from '../src/panel.js';
import { renderReporte } from '../src/reporte.js';
import { compactarConversacion } from '../src/agente.js';

const NUM = '55000001@s.whatsapp.net';
const LID = '99000001@lid';
const conCarpeta = async (fn) => { const dir = await mkdtemp(join(tmpdir(), 'apodos-')); try { await fn(join(dir, 'apodos.json')); } finally { await rm(dir, { recursive: true, force: true }); } };

test('un nombre puesto a mano se guarda en privado, sobrevive al reinicio y se puede quitar', () => conCarpeta(async (archivo) => {
  const apodos = crearApodos({ archivo });
  await apodos.poner(NUM, '  Ana Pérez  ');
  assert.equal(apodos.mapa().get(NUM), 'Ana Pérez');
  assert.equal(crearApodos({ archivo }).mapa().get(NUM), 'Ana Pérez');
  assert.equal((await stat(archivo)).mode & 0o777, 0o600);
  await apodos.poner(NUM, '');
  assert.equal(apodos.mapa().has(NUM), false);
  assert.equal(crearApodos({ archivo }).mapa().has(NUM), false);
}));

test('rechaza ids que no son de WhatsApp y nombres demasiado largos', () => conCarpeta(async (archivo) => {
  const apodos = crearApodos({ archivo });
  await assert.rejects(apodos.poner('../etc/passwd', 'X'), (e) => e.entrada === true);
  await assert.rejects(apodos.poner(NUM, 'x'.repeat(61)), (e) => e.entrada === true);
  await apodos.poner(LID, 'Bien');
  await apodos.poner('120363000000000001@g.us', 'Un grupo');
  assert.equal(apodos.mapa().size, 2);
}));

test('el panel guarda el nombre y lo usa en la lista de chats, por encima del de WhatsApp', () => conCarpeta(async (archivo) => {
  const apodos = crearApodos({ archivo });
  const CHATS = [{ chat: NUM, esGrupo: false, total: 3, primero: '2026-12-01T10:00:00.000Z', ultimo: '2026-12-02T10:00:00.000Z' }];
  const panel = crearPanel({
    almacen: { resumenChats: async () => CHATS, formas: async (c) => [c] },
    evolution: { listarChats: async () => [{ jid: NUM, nombre: '✨' }] },
    apodos, ahora: () => new Date('2026-12-03T10:00:00.000Z'),
  });
  assert.match((await panel({ metodo: 'GET', ruta: '/' })).html, /✨/);
  const r = await panel({ metodo: 'POST', ruta: '/apodos', cuerpo: { jid: NUM, nombre: 'Ana Pérez' } });
  assert.equal(r.estado, 200);
  const html = (await panel({ metodo: 'GET', ruta: '/' })).html;
  assert.match(html, /Ana Pérez/);
  assert.ok(!html.includes('✨'));
  const mala = await panel({ metodo: 'POST', ruta: '/apodos', cuerpo: { jid: 'no-es-un-id', nombre: 'X' } });
  assert.equal(mala.estado, 400);
}));

test('la conversación guardada recuerda quién escribió (autor) para poder renombrarlo después', async () => {
  const c = await compactarConversacion([{ id: 'a', fecha: '2026-12-01T10:00:00.000Z', propio: false, nombre: 'Ana', autor: LID, tipo: 'texto', texto: 'hola' }], { localizarMedio: async () => null });
  assert.equal(c[0].autor, LID);
});

test('en el reporte, cada participante con autor conocido se puede renombrar', () => {
  const conv = [
    { id: 'm1', fecha: '2026-11-09T15:00:00.000Z', quien: 'Ana', autor: LID, propio: false, tipo: 'texto', texto: 'a' },
    { id: 'm2', fecha: '2026-11-09T15:01:00.000Z', quien: 'Yo', propio: true, tipo: 'texto', texto: 'b' },
  ];
  const resumen = { panorama: 'Ana habló.', tareas: [], temas: [], personal: [] };
  const html = renderReporte({ chat: 'a@g.us', nombre: 'G', resumen, conversacion: conv, mensajes: 2 });
  assert.match(html, /<button type="button" class="renombrar" data-jid="99000001@lid" data-nombre="Ana"/);
  assert.equal((html.match(/class="renombrar"/g) ?? []).length, 1, 'Tú no se renombra');
});

test('la pantalla del chat ofrece renombrar al contacto', async () => {
  const panel = crearPanel({
    almacen: { resumenChats: async () => [{ chat: NUM, esGrupo: false, total: 1, primero: '2026-12-01T10:00:00.000Z', ultimo: '2026-12-02T10:00:00.000Z' }], formas: async (c) => [c] },
    evolution: { listarChats: async () => [{ jid: NUM, nombre: 'Ana' }] },
    apodos: { mapa: () => new Map(), poner: async () => {} }, ahora: () => new Date('2026-12-03T10:00:00.000Z'),
  });
  const html = (await panel({ metodo: 'GET', ruta: '/chat', consulta: `chat=${encodeURIComponent(NUM)}` })).html;
  assert.match(html, /<button type="button" class="renombrar-chat" data-jid="55000001@s\.whatsapp\.net"/);
});

test('la pantalla «Nombres» lista a las personas con el nombre de WhatsApp y el tuyo, y deja escribir uno', () => conCarpeta(async (archivo) => {
  const apodos = crearApodos({ archivo });
  await apodos.poner(NUM, 'Ana Pérez');
  const CHATS = [
    { chat: NUM, esGrupo: false, total: 3, primero: '2026-12-01T10:00:00.000Z', ultimo: '2026-12-02T10:00:00.000Z' },
    { chat: LID, esGrupo: false, total: 2, primero: '2026-12-01T10:00:00.000Z', ultimo: '2026-12-01T11:00:00.000Z' },
    { chat: '120363000000000001@g.us', esGrupo: true, total: 9, primero: '2026-12-01T10:00:00.000Z', ultimo: '2026-12-02T12:00:00.000Z' },
  ];
  const panel = crearPanel({
    almacen: { resumenChats: async () => CHATS, formas: async (c) => [c] },
    evolution: { listarChats: async () => [{ jid: NUM, nombre: 'ana <b>' }, { jid: LID, nombre: 'ChavaTrava' }, { jid: '120363000000000001@g.us', nombre: 'Un grupo', grupo: true }] },
    apodos, ahora: () => new Date('2026-12-03T10:00:00.000Z'),
  });
  const r = await panel({ metodo: 'GET', ruta: '/nombres' });
  assert.equal(r.estado, 200);
  const filas = [...r.html.matchAll(/<li class="nombre-fila"[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
  assert.equal(filas.length, 2, 'solo personas, no grupos');
  assert.match(filas[0], /WhatsApp: ana &lt;b&gt;/);
  assert.match(filas[0], /value="Ana Pérez"/);
  assert.match(filas[0], /data-jid="55000001@s\.whatsapp\.net"/);
  assert.match(filas[1], /WhatsApp: ChavaTrava/);
  assert.match(filas[1], /value=""/);
  assert.ok(!r.html.includes('<b>'.concat('"')));
}));
