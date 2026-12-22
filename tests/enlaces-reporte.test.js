import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fichasDeReporte, seccionEnlaces } from '../src/enlaces-reporte.js';
import { markdownAgente } from '../src/agente.js';
import { servirReporte, servirPaquete } from '../src/servidor.js';

const YO = '55000001@s.whatsapp.net';
const datos = { chat: YO, nombre: 'Yo', desde: '2026-11-01', hasta: '2026-11-02', resumen: { panorama: 'p', tareas: [], temas: [], personal: [] },
  conversacion: [{ id: 'a', fecha: '2026-11-01T12:00:00Z', quien: 'Yo', propio: true, tipo: 'texto', texto: 'https://ejemplo.test/uno?utm_source=x y https://ejemplo.test/dos' }] };
const items = [{ id: 'aaa', url: 'https://ejemplo.test/uno', estado: 'listo', ficha: { titulo: '<Uno>', queEs: 'Hace cosas', paraQue: 'Probar', comandos: ['npm i uno'], repos: [{ url: 'https://github.com/a/b', clonar: 'git clone https://github.com/a/b.git' }] } },
  { id: 'bbb', url: 'https://ejemplo.test/dos', estado: 'pendiente' }, { id: 'ccc', url: 'https://ejemplo.test/otro', estado: 'listo', ficha: {} }];

test('solo el chat propio trae fichas, las de los enlaces del periodo', () => {
  assert.deepEqual(fichasDeReporte(datos, items, [YO]).map((i) => i.id), ['aaa', 'bbb']);
  assert.deepEqual(fichasDeReporte({ ...datos, chat: '55000002@s.whatsapp.net' }, items, [YO]), []);
});

test('la sección escapa lo ajeno y avisa de lo que falta', () => {
  const html = seccionEnlaces(items.slice(0, 2));
  assert.match(html, /&lt;Uno&gt;/);
  assert.match(html, /git clone https:\/\/github\.com\/a\/b\.git/);
  assert.match(html, /En espera/);
  assert.equal(seccionEnlaces([]), '');
});

test('«Copiar para IA» incluye lo que había en los enlaces', () => {
  const md = markdownAgente(datos, { enlaces: items.slice(0, 2) });
  assert.match(md, /## Lo que había en mis enlaces/);
  assert.match(md, /Hace cosas/);
  assert.match(md, /npm i uno/);
  assert.ok(!markdownAgente(datos).includes('mis enlaces'));
});

test('un reporte ya guardado y su paquete muestran las fichas sin volver a generarlo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rep-'));
  try {
    await writeFile(join(dir, 'abc-1.html'), '<html><head></head><body><main><div class="columnas">x</div></main></body></html>');
    await writeFile(join(dir, 'abc-1.json'), JSON.stringify(datos));
    const enlaces = async (d) => fichasDeReporte(d, items, [YO]);
    const r = await servirReporte({ dirReportes: dir, id: 'abc-1', enlaces });
    assert.ok(r.html.indexOf('Hace cosas') < r.html.indexOf('class="columnas"'));
    const md = await servirPaquete({ dirReportes: dir, id: 'abc-1', ext: 'md', enlaces });
    assert.match(md.descarga.datos.toString(), /Hace cosas/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
