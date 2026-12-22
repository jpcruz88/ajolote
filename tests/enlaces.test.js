import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraerEnlaces, normalizarEnlace, origenDe, repoDe, abrirAMano } from '../src/enlaces.js';

test('saca los enlaces sin la puntuación que los rodea', () => {
  assert.deepEqual(extraerEnlaces('mira https://ejemplo.test/a, y (https://ejemplo.test/b). También «https://ejemplo.test/c»'),
    ['https://ejemplo.test/a', 'https://ejemplo.test/b', 'https://ejemplo.test/c']);
  assert.deepEqual(extraerEnlaces("url: 'https://ejemplo.test/d'"), ['https://ejemplo.test/d']);
  assert.deepEqual(extraerEnlaces('https://es.wikipedia.test/wiki/Ajolote_(anfibio)'), ['https://es.wikipedia.test/wiki/Ajolote_(anfibio)']);
  assert.deepEqual(extraerEnlaces('sin enlaces'), []);
  assert.deepEqual(extraerEnlaces(undefined), []);
});

test('el mismo enlace con rastreo distinto es uno solo', () => {
  assert.deepEqual(extraerEnlaces('https://ejemplo.test/n?id=1&utm_source=a#x https://ejemplo.test/n?utm_medium=b&id=1'), ['https://ejemplo.test/n?id=1']);
  assert.equal(normalizarEnlace('https://www.instagram.com/reel/abc/?igsh=xyz'), 'https://www.instagram.com/reel/abc/');
  assert.equal(normalizarEnlace('https://x.com/u/status/1?s=46&t=zz'), 'https://x.com/u/status/1');
  assert.equal(normalizarEnlace('https://ejemplo.test/p?s=2'), 'https://ejemplo.test/p?s=2');
  assert.equal(normalizarEnlace('ftp://ejemplo.test/a'), null);
  assert.equal(normalizarEnlace('no es url'), null);
});

test('las formas cortas de YouTube se unifican', () => {
  for (const u of ['https://youtu.be/AbC123?si=q', 'https://www.youtube.com/shorts/AbC123', 'https://m.youtube.com/watch?v=AbC123&si=1']) {
    assert.equal(normalizarEnlace(u), 'https://www.youtube.com/watch?v=AbC123', u);
  }
});

test('reconoce el origen', () => {
  const casos = { 'https://github.com/a/b': 'github', 'https://www.youtube.com/watch?v=1': 'youtube', 'https://instagram.com/p/1': 'instagram', 'https://twitter.com/u/status/1': 'x', 'https://x.com/u/status/1': 'x', 'https://fb.watch/abc': 'facebook', 'https://www.facebook.com/x': 'facebook', 'https://github.com.malo.test/a/b': 'pagina' };
  for (const [url, origen] of Object.entries(casos)) assert.equal(origenDe(url), origen, url);
});

test('saca dueño y nombre de un repositorio de GitHub', () => {
  assert.deepEqual(repoDe('https://github.com/dueno/proyecto'), { dueno: 'dueno', repo: 'proyecto' });
  assert.deepEqual(repoDe('https://github.com/dueno/proyecto.git/tree/main'), { dueno: 'dueno', repo: 'proyecto' });
  for (const u of ['https://github.com/dueno', 'https://github.com/features/actions', 'https://ejemplo.test/a/b', 'https://github.com/a/..']) assert.equal(repoDe(u), null, u);
});

test('documentos, enlaces con acceso y de sesión no se abren solos', () => {
  for (const u of ['https://1drv.ms/x/abc', 'https://drive.google.com/file/d/1', 'https://docs.google.com/document/d/1', 'https://www.dropbox.com/s/a', 'https://empresa.sharepoint.com/:x:/g/a',
    'https://ejemplo.test/a?token=1', 'https://ejemplo.test/a?key=1', 'https://ejemplo.test/cb?code=1', 'https://ejemplo.test/f?X-Amz-Signature=1', 'https://ejemplo.test/unsubscribe/9', 'https://ejemplo.test/login']) {
    assert.equal(abrirAMano(u), true, u);
  }
  for (const u of ['https://github.com/a/b', 'https://ejemplo.test/blog/login-con-passkeys']) assert.equal(abrirAMano(u), false, u);
});
