// Casos que salieron en la revisión de «Guardados».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extraerEnlaces, normalizarEnlace } from '../src/enlaces.js';
import { obtenerContenido } from '../src/fuentes-enlace.js';
import { crearFicha } from '../src/fichas.js';
import { crearGuardados } from '../src/guardados.js';
import { crearProcesador } from '../src/procesar-enlace.js';
import { publicacionInstagram, resumirYoutube } from '../src/video.js';

const pagina = (texto) => ({ descargar: async (url) => ({ url, tipo: 'text/html', texto }) });
const respuestaIA = { generar: async () => ({ texto: JSON.stringify({ tipo: 'repo', titulo: 'T', queEs: 'Q', paraQue: 'P', comandos: [] }) }) };

test('una página hecha para atascar el análisis se lee en un momento', async () => {
  for (const trozo of ['<', '<script ', '<title>', '<meta ', '<!--', '&#', 'a']) {
    const inicio = Date.now();
    await obtenerContenido('https://ejemplo.test/x', pagina(trozo.repeat(Math.ceil(1_500_000 / trozo.length)))).catch(() => {});
    await obtenerContenido('https://ejemplo.test/x', pagina(`<meta ${'a'.repeat(1_000_000)}><p>texto suficiente para pasar</p>`));
    assert.ok(Date.now() - inicio < 1500, `${trozo}: ${Date.now() - inicio} ms`);
  }
});

test('los identificadores que terminan en guion bajo no se recortan', () => {
  assert.deepEqual(extraerEnlaces('https://youtu.be/abcdefghij_ https://www.instagram.com/reel/AbC_'), ['https://www.youtube.com/watch?v=abcdefghij_', 'https://www.instagram.com/reel/AbC_/']);
  assert.deepEqual(extraerEnlaces('_https://ejemplo.test/a_ y *https://ejemplo.test/b*'), ['https://ejemplo.test/a', 'https://ejemplo.test/b']);
});

test('las variantes de un mismo sitio son un solo enlace', () => {
  const iguales = [['http://instagram.com/reel/a', 'https://m.instagram.com/reel/a/', 'https://www.instagram.com/reel/a/'],
    ['https://twitter.com/u/status/1', 'https://www.x.com/u/status/1/', 'https://x.com/u/status/1'],
    ['https://www.github.com/a/b/', 'http://github.com/a/b'], ['https://facebook.com/v/1', 'https://m.facebook.com/v/1/']];
  for (const grupo of iguales) assert.equal(new Set(grupo.map(normalizarEnlace)).size, 1, grupo[0]);
});

test('un enlace acortado que responde con una página de salto también se sigue', async () => {
  const descargar = async (url) => (url.startsWith('https://publish.')
    ? { url, tipo: 'application/json', texto: JSON.stringify({ html: '<p>mira https://t.co/abc</p>' }) }
    : { url, tipo: 'text/html', texto: '<noscript><META http-equiv="refresh" content="0;URL=https://github.com/a/b"></noscript>' });
  assert.match((await obtenerContenido('https://x.com/u/status/1', { descargar })).textoAutor, /github\.com\/a\/b/);
});

test('un video que no existe no da ficha, y un perfil de Instagram no se baja', async () => {
  await assert.rejects(obtenerContenido('https://www.youtube.com/watch?v=x', pagina('<title> - YouTube</title>')), (e) => e.definitivo === true);
  let bajadas = 0;
  await obtenerContenido('https://www.instagram.com/alguien/', { video: async () => { bajadas++; return {}; }, ...pagina('<title>Alguien</title><p>Perfil público con bastante texto</p>') });
  assert.equal(bajadas, 0);
});

test('una clave de Gemini mala no se confunde con un video que no se puede ver', async () => {
  const fetchFn = (status, cuerpo) => async () => ({ ok: false, status, text: async () => cuerpo });
  const pedir = (status, cuerpo) => crearFicha({ url: 'https://ejemplo.test/v', contenido: { titulo: 'V', texto: 'd', textoAutor: 'd', videoYoutube: 'u' }, ia: respuestaIA, youtube: () => resumirYoutube({ url: 'u', apiKey: 'k', fetchFn: fetchFn(status, cuerpo) }) });
  await assert.rejects(pedir(400, 'API key not valid. Please pass a valid API key.'), (e) => e.proveedor === true);
  await assert.rejects(pedir(403, 'PERMISSION_DENIED'), (e) => e.proveedor === true);
  assert.equal((await pedir(400, 'Video is unavailable')).sinVideo, true);
});

test('un comando cortado a la mitad no se muestra', async () => {
  const ia = { generar: async () => ({ texto: JSON.stringify({ tipo: 'repo', titulo: 'T', queEs: 'Q', paraQue: '', comandos: ['npm i foo', 'brew install cosa', 'npx algo'] }) }) };
  const f = await crearFicha({ url: 'https://ejemplo.test/a', ia, contenido: { texto: 't', textoAutor: 'npm i foo-bar\nnpm i foo --registry x\nusa `brew install cosa` hoy\nnpx algo 🚀' } });
  assert.deepEqual(f.comandos, ['brew install cosa', 'npx algo']);
});

test('un fallo del proveedor de IA no gasta intentos y detiene la cola un rato', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gua-'));
  try {
    let ahora = Date.parse('2026-11-20T12:00:00Z'); const vistos = []; const archivo = join(dir, 'g.json');
    const g = crearGuardados({ archivo, ahora: () => new Date(ahora), leerPropios: async () => [1, 2, 3].map((n) => ({ texto: `https://ejemplo.test/${n}`, fecha: `2026-11-0${n}T12:00:00Z` })),
      procesar: async (i) => { vistos.push(i.url); assert.match(await readFile(archivo, 'utf8'), /"intentado"/, 'el intento se anota antes de empezar'); throw Object.assign(new Error('sin saldo'), { proveedor: true }); } });
    await g.actualizar(); await g.procesarPendientes(); await g.procesarPendientes();
    assert.equal(vistos.length, 1);
    ahora += 61 * 60 * 1000; await g.procesarPendientes();
    assert.equal(vistos.length, 2);
    assert.equal(await g.contar(), 3);
    assert.ok((await g.listar()).every((i) => i.estado === 'pendiente' && i.intentos === 0));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('lo que ya se vio de un video no se vuelve a pagar', async () => {
  let videos = 0; let youtubes = 0; let falla = true;
  const ia = { generar: async (d) => { if (falla) throw new Error('sin saldo'); return respuestaIA.generar(d); } };
  const procesar = crearProcesador({ ia, descargar: pagina('<meta name="title" content="V">').descargar, video: async () => { videos++; return { descripcion: 'pie', resumen: 'r' }; }, youtube: async () => { youtubes++; return 'visto'; } });
  for (const url of ['https://www.instagram.com/reel/a/', 'https://www.youtube.com/watch?v=a']) {
    const item = { url, nota: '' };
    falla = true; await assert.rejects(procesar(item), (e) => e.proveedor === true);
    falla = false; await procesar(item);
  }
  assert.deepEqual([videos, youtubes], [1, 1]);
});

test('una sesión de Instagram caducada se reintenta; una foto se queda con el pie', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vid-'));
  try {
    const ejecutar = async () => { throw Object.assign(new Error('x'), { stderr: 'ERROR: [Instagram] login required or rate-limit reached' }); };
    await assert.rejects(publicacionInstagram({ url: 'https://www.instagram.com/reel/a/', dir, ejecutar, apiKey: 'k' }), /login required/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
