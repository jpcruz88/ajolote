// Un agente no puede mandar por WhatsApp nada con pinta de secreto. Claves inventadas y armadas por partes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearEnvio, secretoEn } from '../src/envio.js';

const x = (n) => 'x1'.repeat(n);

test('reconoce claves, tokens, contraseñas y rutas de la computadora', () => {
  for (const t of [
    `la clave es ${'sk' + '-' + x(15)}`, 'AI' + 'za' + x(17), 'AK' + 'IA' + 'ABCD1234'.repeat(2), 'gh' + 'p_' + x(18),
    ['-----BEGIN', 'PRIVATE KEY-----'].join(' '), `eyJ${x(8)}.eyJ${x(8)}.${x(10)}`, 'ab12'.repeat(16),
    'password: ' + x(5), 'la contraseña es=' + x(5), 'API_KEY=' + x(8), 'postgres://admin:' + x(4) + '@host/db', 'está en /Users/alguien/proyecto/.env',
  ]) assert.ok(secretoEn(t), t);
});

test('deja pasar lo normal del trabajo', () => {
  for (const t of [
    'Hecha la prueba: ID 195266, folio 26043, 100 kg', 'Cambia tu contraseña desde el panel', 'El token venció, entra otra vez',
    'Revisa https://example.com/pedidos?id=12', 'Commit 8ff5127 ya en main', 'Falta la ruta /api/external/pedidos',
  ]) assert.equal(secretoEn(t), null, t);
});

test('el envío del agente se rechaza sin repetir el secreto; el del dueño desde el panel sale', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'filtro-'));
  try {
    const chat = '55000001@s.whatsapp.net';
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    await almacen.guardarLote([{ id: 'm1', chat, fecha: '2026-11-10T12:00:00.000Z', nombre: 'Ana', propio: false, tipo: 'texto', texto: 'hola' }]);
    const enviados = [];
    const envio = crearEnvio({ almacen, evolution: { enviarTexto: async (c, t) => { enviados.push(t); return {}; } }, borradores: crearBorradores({ archivo: join(dir, 'b.json') }) });
    const secreto = 'sk' + '-' + x(15);
    await assert.rejects(envio.enviar({ chat, texto: `va: ${secreto}`, estricto: true }), (e) => e.entrada === true && !e.message.includes(secreto));
    assert.equal(enviados.length, 0);
    await envio.enviar({ chat, texto: `va: ${secreto}` });
    assert.equal(enviados.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
