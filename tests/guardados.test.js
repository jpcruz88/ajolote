import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearGuardados } from '../src/guardados.js';

const msj = (texto, dia = 1) => ({ texto, fecha: `2026-11-${String(dia).padStart(2, '0')}T12:00:00.000Z` });
const ficha = { tipo: 'repo', titulo: 'Título', queEs: 'Una herramienta de terminal', paraQue: 'Automatizar', comandos: [], repos: [] };

async function montar(mensajes, { procesar, hoy = { v: '2026-11-20T12:00:00Z' }, ...mas } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'gua-'));
  const archivo = join(dir, 'guardados.json');
  const procesados = []; const pausas = [];
  const piezas = { archivo, leerPropios: async () => mensajes, procesar: async (i) => { procesados.push(i.url); return procesar ? procesar(i) : ficha; }, ahora: () => new Date(hoy.v), esperar: async (ms) => pausas.push(ms), ...mas };
  return { dir, archivo, piezas, procesados, pausas, hoy, g: crearGuardados(piezas), limpiar: () => rm(dir, { recursive: true, force: true }) };
}

test('cada enlace entra una vez, con la nota que lo acompañaba, del más nuevo al más viejo', async () => {
  const t = await montar([msj('ver esto https://ejemplo.test/a', 1), msj('https://ejemplo.test/b', 3), msj('https://ejemplo.test/a?utm_source=x', 2), msj('sin enlace', 4)]);
  try {
    await t.g.actualizar(); await t.g.actualizar(); await t.g.procesarPendientes();
    assert.deepEqual(t.procesados, ['https://ejemplo.test/b', 'https://ejemplo.test/a']);
    const lista = await t.g.listar();
    assert.equal(lista.length, 2);
    assert.equal(lista[0].estado, 'listo');
    assert.equal((await stat(t.archivo)).mode & 0o777, 0o600);
    assert.equal(lista.find((i) => i.url.endsWith('/a')).enviado, '2026-11-02T12:00:00.000Z');
  } finally { await t.limpiar(); }
});

test('corta en el máximo del día y sigue al siguiente; lo ya listo no se repite tras reiniciar', async () => {
  const t = await montar(Array.from({ length: 5 }, (_, i) => msj(`https://ejemplo.test/${i}`, i + 1)), { porDia: 2 });
  try {
    await t.g.actualizar(); await t.g.procesarPendientes(); await t.g.procesarPendientes();
    assert.equal(t.procesados.length, 2);
    assert.equal(await t.g.contar(), 3);
    t.hoy.v = '2026-11-21T12:00:00Z';
    const otra = crearGuardados(t.piezas);
    await otra.actualizar(); await otra.procesarPendientes();
    assert.equal(t.procesados.length, 4);
    assert.equal(new Set(t.procesados).size, 4);
  } finally { await t.limpiar(); }
});

test('un fallo pasajero se reintenta otro día hasta tres veces; uno definitivo no', async () => {
  const procesar = (i) => { throw Object.assign(new Error('falló'), { definitivo: i.url.endsWith('/nunca') }); };
  const t = await montar([msj('https://ejemplo.test/luego', 2), msj('https://ejemplo.test/nunca', 1)], { procesar });
  try {
    await t.g.actualizar();
    for (const dia of [20, 20, 21, 22, 23, 24]) { t.hoy.v = `2026-11-${dia}T12:00:00Z`; await t.g.procesarPendientes(); }
    assert.equal(t.procesados.filter((u) => u.endsWith('/luego')).length, 3);
    assert.equal(t.procesados.filter((u) => u.endsWith('/nunca')).length, 1);
    assert.equal(await t.g.contar(), 0);
    assert.equal((await t.g.listar())[0].motivo, 'falló');
  } finally { await t.limpiar(); }
});

test('tres fallos pasajeros seguidos detienen la ronda', async () => {
  const t = await montar(Array.from({ length: 6 }, (_, i) => msj(`https://ejemplo.test/${i}`, i + 1)), { procesar: () => { throw new Error('sin saldo'); } });
  try { await t.g.actualizar(); await t.g.procesarPendientes(); assert.equal(t.procesados.length, 3); } finally { await t.limpiar(); }
});

test('lo que se abre a mano espera; «abrir» y «reintentar» lo procesan aunque el día esté lleno', async () => {
  const t = await montar([msj('https://drive.google.com/file/d/1', 2), msj('https://ejemplo.test/a', 1)], { porDia: 1 });
  try {
    await t.g.actualizar(); await t.g.procesarPendientes();
    assert.deepEqual(t.procesados, ['https://ejemplo.test/a']);
    const doc = (await t.g.listar()).find((i) => i.estado === 'sin-abrir');
    assert.equal(await t.g.abrir(doc.id), true);
    await t.g.procesarPendientes();
    assert.equal(t.procesados.length, 2);
    assert.equal(await t.g.reintentar(doc.id), false, 'lo que ya está listo no se paga otra vez');
    assert.equal(await t.g.abrir('no-existe'), false);
  } finally { await t.limpiar(); }
});

test('dos rondas a la vez no procesan doble y tras Instagram hay una pausa', async () => {
  const t = await montar([msj('https://www.instagram.com/reel/a/', 2), msj('https://ejemplo.test/a', 1)]);
  try {
    await t.g.actualizar();
    await Promise.all([t.g.procesarPendientes(), t.g.procesarPendientes()]);
    assert.equal(t.procesados.length, 2);
    assert.deepEqual(t.pausas, [60000]);
  } finally { await t.limpiar(); }
});

test('marcar visto y buscar sin acentos', async () => {
  const t = await montar([msj('https://ejemplo.test/a')]);
  try {
    await t.g.actualizar(); await t.g.procesarPendientes();
    const [i] = await t.g.listar();
    assert.equal(await t.g.marcarVisto(i.id, true), true);
    assert.equal((await t.g.listar())[0].visto, true);
    assert.equal((await t.g.buscar(['automatízar', 'xx']))[0].id, i.id);
    assert.deepEqual(await t.g.buscar(['nada']), []);
  } finally { await t.limpiar(); }
});

test('un archivo dañado no se pisa: se aparta', async () => {
  const t = await montar([]);
  try {
    await writeFile(t.archivo, '{roto');
    assert.deepEqual(await crearGuardados(t.piezas).listar(), []);
    assert.ok((await readdir(t.dir)).includes('guardados.json.corrupto'));
  } finally { await t.limpiar(); }
});
