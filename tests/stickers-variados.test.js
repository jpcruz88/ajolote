// Un sticker usado hace poco en un chat no se repite ahí: se usa todo el repertorio. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio } from '../src/envio.js';

const G = '120363000000000001@g.us';

test('los usados hace poco en el chat no se ofrecen ni se pueden repetir', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'variados-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    await almacen.guardarLote([{ id: 'm1', chat: G, fecha: '2026-11-10T12:00:00.000Z', nombre: 'Ana', autor: '99000001@lid', propio: false, tipo: 'texto', texto: 'hola', esGrupo: true }]);
    const dirStickers = join(dir, 'stickers');
    await mkdir(dirStickers);
    for (const n of ['bien', 'cafe', 'dj', 'zen']) await writeFile(join(dirStickers, `${n}.webp`), 'x');
    let n = 0;
    const evolution = { enviarSticker: async () => ({ key: { id: `s${n += 1}` } }) };
    const envio = crearEnvio({ almacen, evolution, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), dirStickers });
    await envio.enviarSticker({ chat: G, nombre: 'bien' });
    await envio.enviarSticker({ chat: G, nombre: 'cafe' });
    assert.deepEqual(await envio.stickersLibres(G), ['dj', 'zen']);
    await assert.rejects(envio.enviarSticker({ chat: G, nombre: 'bien' }), /dj, zen/);
    await envio.enviarSticker({ chat: G, nombre: 'dj' });
    // Con la mitad del repertorio usada después, el primero vuelve a estar libre.
    assert.deepEqual(await envio.stickersLibres(G), ['bien', 'zen']);
    // El de enojo sí puede repetirse.
    await envio.enviarSticker({ chat: G, nombre: 'dj', repetir: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
