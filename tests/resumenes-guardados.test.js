// Resúmenes ya generados de un chat, a la vista, y el último periodo recordado. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardarReporte, registrarReporte, listarReportes } from '../src/reporte.js';
import { periodoRecordado } from '../src/periodo-recordado.js';
import { crearPanel } from '../src/panel.js';
import { inicioDelDia, finDelDia } from '../src/fechas.js';

const A = '55000001@s.whatsapp.net';
const entrada = (id, desde, hasta, creado, mensajes = 2) => ({ id, chat: A, desde: inicioDelDia(desde), hasta: finDelDia(hasta), creado: `${creado}T18:00:00.000Z`, mensajes });

test('de cada periodo sale su resumen más reciente, el último generado primero', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'res-'));
  try {
    for (const e of [entrada('uno-1', '2026-11-01', '2026-11-10', '2026-11-10'), entrada('dos-2', '2026-11-01', '2026-11-05', '2026-11-11'),
      entrada('tres-3', '2026-11-01', '2026-11-10', '2026-11-12'), { ...entrada('otro-4', '2026-11-01', '2026-11-10', '2026-11-12'), chat: 'otro' }]) {
      await guardarReporte({ dir, id: e.id, html: 'x' });
      await registrarReporte({ dir, entrada: e });
    }
    await registrarReporte({ dir, entrada: entrada('sin-archivo', '2026-11-02', '2026-11-03', '2026-11-13') });
    assert.deepEqual((await listarReportes({ dir, chats: [A] })).map((e) => e.id), ['tres-3', 'dos-2']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el último periodo se recuerda; si llegaba hasta ese día, avanza a hoy', () => {
  const hoy = new Date('2026-11-20T18:00:00.000Z');
  const r = (desde, hasta, creado) => periodoRecordado(entrada('x-1', desde, hasta, creado), hoy);
  assert.deepEqual(r('2026-11-01', '2026-11-10', '2026-11-10'), { periodo: 'rango', desde: '2026-11-01', hasta: '2026-11-20' });
  assert.deepEqual(r('2026-11-01', '2026-11-05', '2026-11-10'), { periodo: 'rango', desde: '2026-11-01', hasta: '2026-11-05' });
  assert.equal(r('2026-11-10', '2026-11-10', '2026-11-10').periodo, 'hoy');
  assert.equal(r('2026-11-09', '2026-11-09', '2026-11-10').periodo, 'ayer');
  assert.equal(r('2026-11-04', '2026-11-10', '2026-11-10').periodo, '7dias');
  assert.equal(periodoRecordado(undefined, hoy), null);
});

test('la pantalla del chat lista los resúmenes, con los mensajes nuevos, y pone el periodo', async () => {
  const chat = { chat: A, esGrupo: false, total: 5, primero: '2026-11-01T12:00:00.000Z', ultimo: '2026-11-19T12:00:00.000Z' };
  const panel = crearPanel({
    almacen: { resumenChats: async () => [chat], formas: async (c) => [c], leer: async () => ['01', '02', '03', '04'].map((d) => ({ fecha: `2026-11-${d}T12:00:00.000Z` })) },
    evolution: { listarChats: async () => [] },
    reportes: async () => [entrada('uno-1', '2026-11-01', '2026-11-10', '2026-11-10', 3)],
    ahora: () => new Date('2026-11-20T18:00:00.000Z'),
  });
  const { html } = await panel({ metodo: 'GET', ruta: '/chat', consulta: `chat=${A}` });
  assert.match(html, /Resúmenes guardados/);
  assert.match(html, /href="\/reportes\/uno-1"/);
  assert.match(html, /3 mensajes[^<]*\+1 nuevo/);
  assert.match(html, /value="rango" id="p-rango" checked/);
  assert.match(html, /name="desde" value="2026-11-01"/);
  assert.match(html, /name="hasta" value="2026-11-20"/);
});
