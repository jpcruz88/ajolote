import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { servirPaquete, consultarProgreso, crearRouter, crearServidorHttp } from '../src/servidor.js';
import { inicioDelDia, finDelDia } from '../src/fechas.js';
import { guardarDatosReporte } from '../src/reporte.js';

const loc = (h, m) => new Date(2026, 10, 9, h, m).toISOString();
const DATOS = {
  id: 'abc-123', chat: 'x@g.us', nombre: 'Pedro Muñoz', desde: loc(0, 0), hasta: loc(23, 59), creado: loc(12, 0),
  resumen: { panorama: 'p', tareas: [{ tarea: 'Hacer algo', contexto: 'c', requisitos: [], plazo: '', entregable: '', mensaje: 'hola', mensajeId: 'a', quien: 'Pedro', cuando: '' }], temas: [], personal: [] },
  conversacion: [{ id: 'a', fecha: loc(9, 0), quien: 'Pedro', propio: false, tipo: 'texto', texto: 'hola' }],
};
const almacen = { localizarMedio: async () => null };

async function montar() {
  const dir = await mkdtemp(join(tmpdir(), 'paq-'));
  await guardarDatosReporte({ dir, id: 'abc-123', datos: DATOS });
  return { dir };
}

test('el texto del paquete se sirve como markdown descargable', async () => {
  const { dir } = await montar();
  try {
    const r = await servirPaquete({ dirReportes: dir, almacen, id: 'abc-123', ext: 'md' });
    assert.equal(r.estado, 200);
    assert.match(r.descarga.tipo, /^text\/markdown/);
    assert.match(r.descarga.nombre, /^resumen-pedro-munoz-2026-11-09\.md$/);
    assert.match(r.descarga.datos.toString(), /### 1\. Hacer algo/);
    assert.ok(!r.descarga.datos.toString().includes('imagenes/'), 'el texto solo no promete archivos');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('con ?tarea=N el texto trae solo esa tarea, con el panorama y sin temas', async () => {
  const { dir } = await montar();
  try {
    const dos = { ...DATOS, resumen: { ...DATOS.resumen, temas: [{ titulo: 'Un tema', detalle: 'd', mensajeId: '' }], tareas: [DATOS.resumen.tareas[0], { ...DATOS.resumen.tareas[0], tarea: 'Segunda cosa' }] } };
    await guardarDatosReporte({ dir, id: 'abc-123', datos: dos });
    const r = await servirPaquete({ dirReportes: dir, almacen, id: 'abc-123', ext: 'md', tarea: '2' });
    assert.equal(r.estado, 200);
    const md = r.descarga.datos.toString();
    assert.match(md, /Segunda cosa/);
    assert.ok(!md.includes('Hacer algo') && !md.includes('Un tema'));
    assert.match(r.descarga.nombre, /-tarea-2\.md$/);
    for (const mala of ['0', '3', 'x', '1.5', '-1', '']) {
      assert.equal((await servirPaquete({ dirReportes: dir, almacen, id: 'abc-123', ext: 'md', tarea: mala })).estado, 404, `tarea=${mala}`);
    }
    assert.equal((await servirPaquete({ dirReportes: dir, almacen, id: 'abc-123', ext: 'zip', tarea: '1' })).estado, 404, 'el zip es siempre completo');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el zip trae resumen, conversación y LEEME', async () => {
  const { dir } = await montar();
  try {
    const r = await servirPaquete({ dirReportes: dir, almacen, id: 'abc-123', ext: 'zip' });
    assert.equal(r.descarga.tipo, 'application/zip');
    assert.match(r.descarga.nombre, /\.zip$/);
    const z = r.descarga.datos;
    assert.equal(z.readUInt32LE(0), 0x04034b50);
    const nombres = [];
    let pos = z.readUInt32LE(z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
    while (z.readUInt32LE(pos) === 0x02014b50) { const n = z.readUInt16LE(pos + 28); nombres.push(z.toString('utf8', pos + 46, pos + 46 + n)); pos += 46 + n + z.readUInt16LE(pos + 30) + z.readUInt16LE(pos + 32); }
    assert.deepEqual(nombres, ['LEEME.md', 'resumen.md', 'conversacion.md']);
    void inflateRawSync;
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('sin datos guardados, con un id raro o con otra extensión es 404', async () => {
  const { dir } = await montar();
  try {
    for (const [id, ext] of [['otro-id', 'md'], ['../abc-123', 'md'], ['abc-123', 'exe'], ['', 'zip'], ['ABC', 'md']]) {
      const r = await servirPaquete({ dirReportes: dir, almacen, id, ext });
      assert.equal(r.estado, 404, `${id}.${ext}`);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('el router manda /reportes/<id>.md y .zip al paquete y exige el Host permitido; el html sigue igual', async () => {
  const vistos = [];
  const enrutar = crearRouter({
    webhook: async () => ({ estado: 200, cuerpo: {} }),
    panel: async () => ({ estado: 200, html: 'panel' }),
    paquete: async (p) => { vistos.push(p); return { estado: 200, descarga: { tipo: 'text/plain', nombre: 'a.md', datos: Buffer.from('x') } }; },
    dirReportes: '/nada',
    hosts: ['127.0.0.1:3100'],
  });
  const h = { host: '127.0.0.1:3100' };
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/reportes/abc-123.md', cabeceras: h })).estado, 200);
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/reportes/abc-123.zip', cabeceras: h })).estado, 200);
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/reportes/abc-123.md?tarea=2', cabeceras: h })).estado, 200);
  assert.deepEqual(vistos, [{ id: 'abc-123', ext: 'md', tarea: null }, { id: 'abc-123', ext: 'zip', tarea: null }, { id: 'abc-123', ext: 'md', tarea: '2' }]);
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/reportes/abc-123.md', cabeceras: { host: 'otro.example' } })).estado, 403);
  assert.equal((await enrutar({ metodo: 'GET', ruta: '/reportes/abc-123', cabeceras: h })).estado, 404, 'el html sigue su camino (no existe en /nada)');
});

test('el servidor entrega la descarga con su tipo, nombre y sin dejar que el navegador adivine', async () => {
  const servidor = crearServidorHttp({ manejar: async () => ({ estado: 200, descarga: { tipo: 'application/zip', nombre: 'resumen-x.zip', datos: Buffer.from('PK-contenido') } }) });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${servidor.address().port}/cualquiera`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/zip');
    assert.match(r.headers.get('content-disposition'), /^attachment; filename="resumen-x\.zip"/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(await r.text(), 'PK-contenido');
  } finally { servidor.close(); }
});

test('GET /resumen/estado entrega la fase de la generación en curso y exige el Host permitido', async () => {
  const vistos = [];
  const enrutar = crearRouter({
    webhook: async () => ({ estado: 200, cuerpo: {} }),
    panel: async () => ({ estado: 200, html: 'panel' }),
    progreso: (p) => { vistos.push(p); return { estado: 200, cuerpo: { fase: 'transcribiendo', hecho: 3, total: 10 } }; },
    dirReportes: '/nada',
    hosts: ['127.0.0.1:3100'],
  });
  const r = await enrutar({ metodo: 'GET', ruta: '/resumen/estado?chat=a%40g.us&desde=2026-11-09&hasta=2026-11-09', cabeceras: { host: '127.0.0.1:3100' } });
  assert.deepEqual(r.cuerpo, { fase: 'transcribiendo', hecho: 3, total: 10 });
  assert.deepEqual(vistos, [{ chat: 'a@g.us', desde: '2026-11-09', hasta: '2026-11-09' }]);
  const raro = await enrutar({ metodo: 'GET', ruta: '/resumen/estado?chat=a%40g.us', cabeceras: { host: 'otro.example' } });
  assert.equal(raro.estado, 403);
});

test('el avance se busca con el mismo periodo (inicio y fin del día) con que se genera, y una fecha rara no rompe', () => {
  const pedidos = [];
  const leer = (p) => { pedidos.push(p); return { fase: 'resumiendo', inicio: 1 }; };
  const r = consultarProgreso({ chat: 'a@g.us', desde: '2026-11-09', hasta: '2026-11-10' }, leer);
  assert.deepEqual(pedidos, [{ chat: 'a@g.us', desde: inicioDelDia('2026-11-09'), hasta: finDelDia('2026-11-10') }]);
  assert.equal(r.fase, 'resumiendo');
  assert.deepEqual(consultarProgreso({ chat: 'a@g.us', desde: '2026-11-09', hasta: '2026-11-10' }, () => null), { fase: null });
  for (const mala of ['', 'ayer', '2026-13-45x']) {
    assert.deepEqual(consultarProgreso({ chat: 'a@g.us', desde: mala, hasta: mala }, () => { throw new Error('no debía llamarse'); }), { fase: null }, mala);
  }
});
