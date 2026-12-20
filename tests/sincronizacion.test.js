import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearSincronizacion } from '../src/sincronizacion.js';

const MIN = 60 * 1000;

async function montar() {
  const dir = await mkdtemp(join(tmpdir(), 'sync-'));
  const archivo = join(dir, 'sincronizacion.json');
  const reloj = { ms: Date.UTC(2026, 11, 15, 12, 0, 0) };
  const ahora = () => new Date(reloj.ms);
  return { dir, archivo, reloj, ahora, sync: crearSincronizacion({ archivo, ahora }), de: () => crearSincronizacion({ archivo, ahora }) };
}

test('sin lotes no hay nada que mostrar', async () => {
  const { dir, sync } = await montar();
  try {
    assert.equal((await sync.leer()).estado, 'sin-datos');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un lote nuevo: sincronizando, con porcentaje y mensajes guardados acumulados', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 100, nuevos: 90, progreso: 10 });
    reloj.ms += 1 * MIN;
    await sync.registrarLote({ recibidos: 50, nuevos: 40, progreso: 20 });
    const v = await sync.leer();
    assert.equal(v.estado, 'sincronizando');
    assert.equal(v.progreso, 20);
    assert.equal(v.guardados, 130);
    assert.equal(v.recibidos, 150);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('calcula cuánto falta con el ritmo de la ronda actual', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 10 });
    assert.equal((await sync.leer()).faltanMin, null, 'con un solo lote no se puede estimar');
    reloj.ms += 2 * MIN;
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 30 });
    assert.equal((await sync.leer()).faltanMin, 7); // 20 puntos en 2 min = 10 por min; faltan 70
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('si el porcentaje vuelve a bajar empieza otra ronda y se borra la estimación', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 90 });
    reloj.ms += MIN;
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 100 });
    reloj.ms += MIN;
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 6 });
    const v = await sync.leer();
    assert.equal(v.progreso, 6);
    assert.equal(v.faltanMin, null);
    assert.equal(v.guardados, 3, 'los mensajes guardados siguen sumando');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('sin porcentaje de Evolution muestra solo los mensajes guardados', async () => {
  const { dir, sync } = await montar();
  try {
    await sync.registrarLote({ recibidos: 10, nuevos: 10 });
    const v = await sync.leer();
    assert.equal(v.estado, 'sincronizando');
    assert.equal(v.progreso, null);
    assert.equal(v.faltanMin, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('en silencio 3 minutos: al 100 % terminó; antes del 100 % se detuvo', async () => {
  const a = await montar();
  const b = await montar();
  try {
    await a.sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 100 });
    await b.sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 64 });
    a.reloj.ms += 2 * MIN; b.reloj.ms += 2 * MIN;
    assert.equal((await a.sync.leer()).estado, 'sincronizando');
    a.reloj.ms += 2 * MIN; b.reloj.ms += 2 * MIN;
    const va = await a.sync.leer();
    const vb = await b.sync.leer();
    assert.equal(va.estado, 'terminado');
    assert.equal(va.hace, 240);
    assert.equal(vb.estado, 'detenido');
    assert.equal(vb.progreso, 64);
  } finally {
    await rm(a.dir, { recursive: true, force: true });
    await rm(b.dir, { recursive: true, force: true });
  }
});

test('una sincronización terminada hace más de un día ya no se muestra', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 100 });
    reloj.ms += 25 * 60 * MIN;
    assert.equal((await sync.leer()).estado, 'sin-datos');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un error marca fallo con su motivo y el siguiente lote bueno lo quita', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 40 });
    await sync.registrarError('No se pudo guardar un lote del historial');
    const v = await sync.leer();
    assert.equal(v.estado, 'fallo');
    assert.equal(v.error, 'No se pudo guardar un lote del historial');
    reloj.ms += MIN;
    await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso: 50 });
    assert.equal((await sync.leer()).estado, 'sincronizando');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un error sin lotes previos también se muestra', async () => {
  const { dir, sync } = await montar();
  try {
    await sync.registrarError('WhatsApp se desconectó durante la sincronización');
    assert.equal((await sync.leer()).estado, 'fallo');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('tras 30 minutos sin lotes, el siguiente empieza una sincronización nueva', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    await sync.registrarLote({ recibidos: 100, nuevos: 100, progreso: 100 });
    reloj.ms += 40 * MIN;
    await sync.registrarLote({ recibidos: 5, nuevos: 5, progreso: 5 });
    assert.equal((await sync.leer()).guardados, 5);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el estado sobrevive a un reinicio del servicio y un archivo dañado se ignora', async () => {
  const { dir, archivo, sync, de } = await montar();
  try {
    await sync.registrarLote({ recibidos: 7, nuevos: 7, progreso: 33 });
    const v = await de().leer();
    assert.equal(v.guardados, 7);
    assert.equal(v.progreso, 33);
    await writeFile(archivo, '{no es json');
    assert.equal((await de().leer()).estado, 'sin-datos');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un lote rezagado que llega después del 100 % no reabre la ronda ni la marca como detenida', async () => {
  const { dir, sync, reloj } = await montar();
  try {
    // Evolution manda el último lote (pequeño) casi a la vez que el anterior y puede procesarse antes.
    for (const progreso of [88, 94, 100, 99]) {
      await sync.registrarLote({ recibidos: 1, nuevos: 1, progreso });
      reloj.ms += 100;
    }
    reloj.ms += 12 * MIN;
    const v = await sync.leer();
    assert.equal(v.estado, 'terminado');
    assert.equal(v.progreso, 100);
    assert.equal(v.guardados, 4, 'el lote rezagado también se cuenta');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
