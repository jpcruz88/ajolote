import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obtenerContenido } from '../src/fuentes-enlace.js';

// `descargar` falso: cada dirección responde con su texto; las que no están dan 404.
const web = (paginas) => {
  const pedidas = [];
  const descargar = async (url) => {
    pedidas.push(url);
    const p = paginas[url];
    if (!p) throw Object.assign(new Error('La página respondió 404'), { definitivo: true });
    if (p instanceof Error) throw p;
    return { url: p.url ?? url, tipo: p.tipo ?? 'text/html', texto: p.texto ?? '' };
  };
  return { descargar, pedidas };
};

test('de un repositorio de GitHub toma sus datos y el README', async () => {
  const { descargar } = web({
    'https://api.github.com/repos/dueno/proyecto': { texto: JSON.stringify({ full_name: 'dueno/proyecto', description: 'Hace cosas', language: 'Rust', stargazers_count: 12 }) },
    'https://api.github.com/repos/dueno/proyecto/readme': { texto: '# Proyecto\n\nnpm install proyecto\n' },
  });
  const c = await obtenerContenido('https://github.com/dueno/proyecto/tree/main', { descargar });
  assert.equal(c.titulo, 'dueno/proyecto');
  assert.match(c.texto, /Hace cosas/);
  assert.match(c.texto, /Rust/);
  assert.match(c.textoAutor, /^npm install proyecto$/m);
});

test('sin README no falla, y el límite de la API de GitHub se reintenta', async () => {
  const sin = web({ 'https://api.github.com/repos/a/b': { texto: '{"full_name":"a/b","description":"x"}' } });
  assert.equal((await obtenerContenido('https://github.com/a/b', sin)).titulo, 'a/b');
  const limite = web({ 'https://api.github.com/repos/a/b': Object.assign(new Error('La página pide iniciar sesión o no deja entrar'), { definitivo: true }) });
  await assert.rejects(obtenerContenido('https://github.com/a/b', limite), (e) => e.definitivo === false);
});

test('de una página saca título, texto sin etiquetas y los repositorios que enlaza', async () => {
  const html = '<html><head><title>Nota &amp; más</title><meta property="og:description" content="Resumen corto"><style>.x{}</style></head><body><script>var a=1</script><h1>Titular</h1><p>Cuerpo</p><pre>git clone https://github.com/a/b</pre><a href="https://github.com/c/d">repo</a></body></html>';
  const c = await obtenerContenido('https://ejemplo.test/nota', web({ 'https://ejemplo.test/nota': { texto: html } }));
  assert.equal(c.titulo, 'Nota & más');
  assert.match(c.texto, /Resumen corto/);
  assert.match(c.texto, /Titular\n+Cuerpo/);
  assert.ok(!/var a=1|\.x\{\}/.test(c.texto));
  assert.match(c.textoAutor, /https:\/\/github\.com\/c\/d/);
});

test('una pantalla de inicio de sesión, un archivo que no es texto y una página vacía no dan ficha', async () => {
  const casos = {
    'https://www.facebook.com/a': { texto: '<title>Facebook</title><body>Log in</body>' },
    'https://ejemplo.test/b': { url: 'https://ejemplo.test/login?next=b', texto: '<title>Entrar</title><p>Contraseña</p>' },
    'https://ejemplo.test/c.zip': { tipo: 'application/zip', texto: 'PK' },
    'https://ejemplo.test/d': { texto: '<script>app()</script>' },
  };
  for (const url of Object.keys(casos)) await assert.rejects(obtenerContenido(url, web(casos)), (e) => e.definitivo === true, url);
});

test('de X usa el extracto público y abre los enlaces acortados', async () => {
  const { descargar, pedidas } = web({
    'https://publish.twitter.com/oembed?omit_script=1&url=https%3A%2F%2Fx.com%2Fu%2Fstatus%2F1': { tipo: 'application/json', texto: JSON.stringify({ author_name: 'Alguien', html: '<blockquote><p>Miren <a href="https://t.co/abc">https://t.co/abc</a></p>&mdash; Alguien</blockquote>' }) },
    'https://t.co/abc': { url: 'https://github.com/a/b', texto: '' },
  });
  const c = await obtenerContenido('https://x.com/u/status/1', { descargar });
  assert.match(c.titulo, /Alguien/);
  assert.match(c.texto, /Miren/);
  assert.match(c.textoAutor, /https:\/\/github\.com\/a\/b/);
  assert.ok(pedidas.includes('https://t.co/abc'));
});

test('de YouTube toma título y descripción y marca el video para verlo', async () => {
  const html = '<meta name="title" content="Mi video"><script>{"shortDescription":"Línea 1\\nbrew install cosa"}</script>';
  const url = 'https://www.youtube.com/watch?v=abc';
  const c = await obtenerContenido(url, web({ [url]: { texto: html } }));
  assert.equal(c.titulo, 'Mi video');
  assert.equal(c.textoAutor, 'Línea 1\nbrew install cosa');
  assert.equal(c.videoYoutube, url);
});

test('de Instagram usa lo que entrega el video y solo el pie cuenta como texto del autor', async () => {
  const video = async () => ({ descripcion: 'pie con github.com/a/b', resumen: 'en el video dicen npm i x' });
  const c = await obtenerContenido('https://www.instagram.com/reel/a/', { video });
  assert.equal(c.textoAutor, 'pie con github.com/a/b');
  assert.match(c.texto, /npm i x/);
  assert.equal(c.sinVideo, false);
  const sin = await obtenerContenido('https://www.instagram.com/p/b/', { video: async () => ({ descripcion: 'solo pie', sinVideo: true }) });
  assert.equal(sin.sinVideo, true);
  await assert.rejects(obtenerContenido('https://www.instagram.com/p/c/', { video: async () => ({ descripcion: '', sinVideo: true }) }));
});
