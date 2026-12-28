import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearMemoriaGrupos } from '../src/nombres-grupos.js';
import { crearClienteEvolution } from '../src/evolution.js';
import { Almacen } from '../src/almacen.js';
import { TodosLosChats } from '../src/vigilados.js';
import { crearConversacion } from '../src/conversacion.js';

const G1 = '120363000000000001@g.us';
const G2 = '120363000000000002@g.us';

async function conCarpeta(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'nombres-grupos-'));
  try { await fn(dir, join(dir, 'nombres-grupos.json')); } finally { await rm(dir, { recursive: true, force: true }); }
}

// Evolution de mentira: `grupos` undefined imita el límite de WhatsApp (la lista oficial falla).
function cliente(archivo, estado) {
  const fetchFn = async (url) => {
    const cuerpo = url.includes('/group/fetchAllGroups/') ? estado.grupos : url.includes('/chat/findContacts/') ? (estado.contactos ?? []) : [];
    return { ok: cuerpo !== undefined, status: cuerpo === undefined ? 500 : 200, json: async () => cuerpo };
  };
  return crearClienteEvolution({ url: 'http://evo', apiKey: 'K', instancia: 'i', fetchFn, memoriaGrupos: crearMemoriaGrupos({ archivo }), ahora: () => estado.hora ?? 0 });
}
const nombres = async (c) => Object.fromEntries((await c.listarChats()).map((x) => [x.jid, x.nombre]));

test('si la lista oficial de grupos falla, cada grupo conserva su último nombre, también tras reiniciar', () => conCarpeta(async (_dir, archivo) => {
  const estado = { grupos: [{ id: G1, subject: 'Equipo' }, { id: G2, subject: 'Familia' }] };
  await cliente(archivo, estado).listarChats();
  estado.grupos = undefined;
  estado.contactos = [{ remoteJid: G1, pushName: 'Quien escribió al final' }];
  const reiniciado = cliente(archivo, estado);
  assert.deepEqual(await nombres(reiniciado), { [G1]: 'Equipo', [G2]: 'Familia' });
}));

test('un grupo que ya no está en la lista oficial conserva su nombre y un cambio de nombre se actualiza', () => conCarpeta(async (_dir, archivo) => {
  const estado = { grupos: [{ id: G1, subject: 'Equipo' }, { id: G2, subject: 'Familia' }] };
  const c = cliente(archivo, estado);
  await c.listarChats();
  estado.grupos = [{ id: G1, subject: 'Equipo nuevo' }];
  estado.hora = 6 * 60 * 60 * 1000;
  assert.deepEqual(await nombres(c), { [G1]: 'Equipo nuevo', [G2]: 'Familia' });
}));

test('un nombre vacío no borra el recordado y un archivo dañado no rompe la lista', () => conCarpeta(async (_dir, archivo) => {
  await writeFile(archivo, '{dañado');
  const recordar = crearMemoriaGrupos({ archivo });
  await recordar([{ id: G1, subject: 'Equipo' }]);
  const despues = await crearMemoriaGrupos({ archivo })([{ id: G1, subject: '  ' }]);
  assert.deepEqual([...despues], [[G1, 'Equipo']]);
}));

test('la conversación titula con el nombre de los contactos cuando la lista de chats no lo trae', () => conCarpeta(async (dir) => {
  const almacen = new Almacen({ dir, vigilados: new TodosLosChats() });
  const manejar = crearConversacion({ almacen, vigilados: new TodosLosChats(), nombrePara: async () => undefined, nombres: async () => new Map([[G1, 'Grupo anterior']]), version: '1.2.3' });
  const r = await manejar({ ruta: '/conversacion?' + new URLSearchParams({ chat: G1, desde: '2026-11-09', hasta: '2026-11-09' }) });
  assert.match(r.html, /<h1>Grupo anterior<\/h1>/);
}));
