import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parejasDelMismoContacto } from '../src/chats.js';
import { Almacen } from '../src/almacen.js';
import { TodosLosChats } from '../src/vigilados.js';
import { crearPanel } from '../src/panel.js';

const NUM = '55000001@s.whatsapp.net';
const LID = '99000001@lid';

test('une un @lid con el número que tiene su mismo nombre, sin distinguir mayúsculas ni espacios al final', () => {
  const chats = [{ jid: NUM, nombre: 'Chava Flores' }, { jid: LID, nombre: 'chava flores ' }, { jid: '55000002@s.whatsapp.net', nombre: 'Otra' }];
  assert.deepEqual(parejasDelMismoContacto(chats), [[LID, NUM]]);
});

test('no une grupos, nombres vacíos ni casos ambiguos', () => {
  assert.deepEqual(parejasDelMismoContacto([{ jid: '1@g.us', nombre: 'X', esGrupo: true }, { jid: '2@lid', nombre: 'X' }]), []);
  assert.deepEqual(parejasDelMismoContacto([{ jid: NUM, nombre: '' }, { jid: LID, nombre: '' }]), []);
  assert.deepEqual(parejasDelMismoContacto([{ jid: NUM, nombre: 'Ana' }, { jid: '55000003@s.whatsapp.net', nombre: 'Ana' }, { jid: LID, nombre: 'Ana' }]), []);
  assert.deepEqual(parejasDelMismoContacto([{ jid: LID, nombre: 'Solo lid' }]), []);
});

const msg = (chat, id, texto) => ({ id, chat, fecha: `2026-12-1${id.slice(-1)}T15:00:00.000Z`, propio: false, nombre: 'Chava Flores', tipo: 'texto', texto });

test('el panel muestra una sola vez a la persona que estaba como número y como @lid, con todos sus mensajes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dup-'));
  try {
    const almacen = new Almacen({ dir, vigilados: new TodosLosChats() });
    await almacen.guardar(msg(NUM, 'a1', 'uno'));
    await almacen.guardar(msg(LID, 'b2', 'dos'));
    await almacen.guardar(msg(LID, 'b3', 'tres'));
    const panel = crearPanel({ almacen, evolution: { listarChats: async () => [{ jid: NUM, nombre: 'Chava Flores' }, { jid: LID, nombre: 'Chava Flores ' }] } });
    const html = (await panel({ metodo: 'GET', ruta: '/' })).html;
    assert.equal((html.match(/<span class="nombre">Chava Flores<\/span>/g) ?? []).length, 1);
    assert.match(html, /3 mensajes/);
    assert.equal((await almacen.leer({ chat: NUM })).length, 3, 'su conversación trae lo de las dos formas');
    assert.ok((await almacen.formas(LID)).includes(NUM));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
