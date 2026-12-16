import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { procesarMedio } from '../src/medios.js';

async function conArchivo(fn, nombre = 'm1.ogg', bytes = Buffer.from('datos-de-audio')) {
  const dir = await mkdtemp(join(tmpdir(), 'medios-'));
  try {
    const ruta = join(dir, nombre);
    await writeFile(ruta, bytes);
    await fn(ruta, bytes);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function fakeFetch(texto, { status = 200 } = {}) {
  const llamadas = [];
  const fn = async (url, opts) => {
    llamadas.push({ url, opts, body: JSON.parse(opts.body) });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }),
      text: async () => 'error',
    };
  };
  fn.llamadas = llamadas;
  return fn;
}

test('audio: envía inlineData base64 con el mimetype y devuelve la transcripción', async () => {
  await conArchivo(async (ruta, bytes) => {
    const f = fakeFetch('hola, mañana te mando el reporte');
    const r = await procesarMedio({
      tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'K', model: 'm', fetchFn: f,
    });
    assert.equal(r, 'hola, mañana te mando el reporte');
    const parts = f.llamadas[0].body.contents[0].parts;
    const inline = parts.find((p) => p.inlineData).inlineData;
    assert.equal(inline.mimeType, 'audio/ogg');
    assert.equal(inline.data, bytes.toString('base64'));
    const prompt = parts.find((p) => p.text).text;
    assert.match(prompt, /Transcribe este audio en el idioma en que se habla, sin traducir/);
    assert.doesNotMatch(prompt, /en español/);
  });
});

test('imagen: usa el prompt de descripción en una línea', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('Captura de una factura');
    const r = await procesarMedio({
      tipo: 'imagen', ruta, mimetype: 'image/jpeg', apiKey: 'K', model: 'm', fetchFn: f,
    });
    assert.equal(r, 'Captura de una factura');
    const parts = f.llamadas[0].body.contents[0].parts;
    assert.match(parts.find((p) => p.text).text, /Describe esta imagen con detalle/);
  }, 'm2.jpg');
});

test('caché: escribe <ruta>.txt y la segunda llamada no usa fetch', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('texto uno');
    await procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'K', model: 'm', fetchFn: f });
    assert.equal(await readFile(`${ruta}.txt`, 'utf8'), 'texto uno');
    const f2 = fakeFetch('otro');
    const r = await procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'K', model: 'm', fetchFn: f2 });
    assert.equal(r, 'texto uno');
    assert.equal(f2.llamadas.length, 0);
  });
});

test('respuesta 400: lanza error en español con cause y sin filtrar la clave', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('', { status: 400 });
    await assert.rejects(
      procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'CLAVE-SECRETA', model: 'm', fetchFn: f }),
      (e) => {
        assert.equal(e.message, 'no se pudo procesar el medio');
        assert.ok(e.cause);
        assert.ok(!String(e.cause.message).includes('CLAVE-SECRETA'));
        return true;
      },
    );
  });
});

test('fallo de red: también lanza el error en español con cause', async () => {
  await conArchivo(async (ruta) => {
    const f = async () => { throw new Error('ECONNRESET'); };
    await assert.rejects(
      procesarMedio({ tipo: 'imagen', ruta, mimetype: 'image/png', apiKey: 'K', model: 'm', fetchFn: f }),
      (e) => e.message === 'no se pudo procesar el medio' && e.cause.message === 'ECONNRESET',
    );
  });
});

test('envía a Gemini el mimetype base, sin parámetros (audio/ogg; codecs=opus -> audio/ogg)', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('ok');
    await procesarMedio({
      tipo: 'audio', ruta, mimetype: 'audio/ogg; codecs=opus', apiKey: 'K', model: 'm', fetchFn: f,
    });
    const inline = f.llamadas[0].body.contents[0].parts.find((p) => p.inlineData).inlineData;
    assert.equal(inline.mimeType, 'audio/ogg');
  });
});

test('audio con transcripción local: no llama a Gemini y deja el texto en caché', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('no debería usarse');
    const local = async ({ ruta: r }) => { assert.equal(r, ruta); return 'texto local'; };
    const r = await procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'K', fetchFn: f, transcribirLocal: local });
    assert.equal(r, 'texto local');
    assert.equal(f.llamadas.length, 0);
    assert.equal(await readFile(`${ruta}.txt`, 'utf8'), 'texto local');
  });
});

test('audio: si la transcripción local falla usa Gemini', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('texto de gemini');
    const local = async () => { throw new Error('whisper no arrancó'); };
    const r = await procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', apiKey: 'K', fetchFn: f, transcribirLocal: local });
    assert.equal(r, 'texto de gemini');
    assert.equal(f.llamadas.length, 1);
  });
});

test('audio: si la transcripción local falla y no hay clave de Gemini, el error es el de la transcripción local', async () => {
  await conArchivo(async (ruta) => {
    const local = async () => { throw new Error('whisper no arrancó'); };
    await assert.rejects(
      procesarMedio({ tipo: 'audio', ruta, mimetype: 'audio/ogg', transcribirLocal: local }),
      (e) => e.message === 'no se pudo procesar el medio' && /whisper no arrancó/.test(e.cause.message),
    );
  });
});

test('las imágenes siguen yendo a Gemini aunque haya transcripción local', async () => {
  await conArchivo(async (ruta) => {
    const f = fakeFetch('una foto');
    const local = async () => { throw new Error('no debe llamarse'); };
    const r = await procesarMedio({ tipo: 'imagen', ruta, mimetype: 'image/jpeg', apiKey: 'K', fetchFn: f, transcribirLocal: local });
    assert.equal(r, 'una foto');
  }, 'f.jpg');
});

test('el prompt de imágenes pide copiar todo el texto visible, para poder usarlo como evidencia', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'medios-ocr-'));
  try {
    const ruta = join(dir, 'foto.jpg');
    await writeFile(ruta, Buffer.from([0xff, 0xd8, 0xff]));
    let prompt;
    const fetchFn = async (url, opts) => { prompt = JSON.parse(opts.body).contents[0].parts[0].text; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 }); };
    await procesarMedio({ tipo: 'imagen', ruta, mimetype: 'image/jpeg', apiKey: 'k', fetchFn });
    assert.match(prompt, /todo el texto visible/);
    assert.match(prompt, /tal cual/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
