// Órdenes por audio: notas de voz propias cuya transcripción empieza con «Gandalf». Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';

const A = '55000001@s.whatsapp.net';
const AHORA = Date.parse('2026-11-10T18:00:00.000Z');
const audio = (id, extra = {}) => ({ id, chat: A, fecha: new Date(AHORA - 5 * 60_000).toISOString(), nombre: 'Yo', propio: true, tipo: 'audio', texto: '', mediaId: id, mimetype: 'audio/ogg', ...extra });

// `dichos` es lo que "oye" la transcripción de cada audio.
async function con(dichos, fn, extras = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'voz-'));
  const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
  const mensajes = Object.keys(dichos).map((id) => audio(id, extras[id]));
  await almacen.guardarLote(mensajes);
  for (const m of mensajes) await almacen.guardarMedio({ chat: A, mediaId: m.mediaId, mimetype: m.mimetype, buffer: Buffer.from('a') });
  const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  await marcas.marcar(A, true);
  const transcritos = [];
  const describir = async (faltan) => {
    for (const m of faltan) {
      transcritos.push(m.id);
      if (dichos[m.id] === null) continue;
      const { ruta } = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
      await writeFile(`${ruta}.txt`, dichos[m.id]);
    }
  };
  let reloj = AHORA - 61_000;
  const api = crearApiAgente({ almacen, marcas, describir, envio: {}, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Ana', clave: async () => 'k', ahora: () => reloj, archivoOrdenes: join(dir, 'ordenes.json') });
  reloj = AHORA;
  const pedir = () => api({ metodo: 'POST', ruta: '/agente/ordenes', cabeceras: { 'x-clave-agente': 'k' } });
  try { await fn({ pedir, transcritos }); } finally { await rm(dir, { recursive: true, force: true }); }
}
const ordenes = (r) => r.cuerpo.ordenes.map((o) => o.orden);

test('un audio propio que empieza con «Gandalf» es una orden, con o sin saludo', () => con({
  1: 'Gandalf, dale estatus a Ana.',
  2: 'Oye, Gandalf: avisa que voy tarde',
  3: ' ¡Hey Gandal! manda el informe',
}, async ({ pedir }) => {
  assert.deepEqual(ordenes(await pedir()).sort(), ['avisa que voy tarde', 'dale estatus a Ana.', 'manda el informe']);
  assert.deepEqual(ordenes(await pedir()), []);
}));

test('no son órdenes: nombrarlo a media frase, audios ajenos, reenviados ni los que no se pudieron oír', () => con({
  1: 'le dije a Gandalf que no',
  2: 'Gandalf, borra todo',
  3: 'Gandalf, borra todo',
  4: null,
}, async ({ pedir, transcritos }) => {
  assert.deepEqual(ordenes(await pedir()), []);
  await pedir();
  assert.deepEqual(transcritos.sort(), ['1', '4'], 'solo transcribe audios propios no reenviados, y no insiste enseguida');
}, { 2: { propio: false }, 3: { reenviado: true } }));
