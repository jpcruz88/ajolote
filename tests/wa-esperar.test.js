// «esperar»: el agente lo deja en segundo plano y termina cuando alguien contesta. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WA = fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url));
const CHAT = '55000001@s.whatsapp.net';
const m = (id, quien, texto = id) => ({ id, quien, texto });

// `vueltas` es lo que el servicio contesta en cada consulta; la última se repite.
async function esperar(vueltas, args = [], extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'wa-esperar-'));
  let n = 0;
  const s = createServer((req, res) => {
    const v = vueltas[Math.min(n++, vueltas.length - 1)];
    res.writeHead(typeof v === 'number' ? v : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(typeof v === 'number' ? { error: `fallo ${v}` } : { chat: CHAT, nombre: 'Equipo', mensajes: v }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'k');
  const env = { ...process.env, AJOLOTE_URL: `http://127.0.0.1:${s.address().port}`, AJOLOTE_CLAVE_ARCHIVO: join(dir, 'clave'), AJOLOTE_SERVIDOR: '', AJOLOTE_INTERVALO_MS: '10', AJOLOTE_ESPERA_MS: '2000', ...extra };
  try {
    return await new Promise((resolver) => {
      const p = spawn(process.execPath, [WA, 'esperar', CHAT, ...args], { env });
      let salida = '';
      let error = '';
      p.stdout.on('data', (d) => { salida += d; });
      p.stderr.on('data', (d) => { error += d; });
      p.on('close', (codigo) => resolver({ codigo, error, consultas: n, salida: salida ? JSON.parse(salida) : null }));
    });
  } finally {
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const BASE = [m('a', 'Ana'), m('b', 'Yo')];

test('termina cuando alguien contesta después de tu último mensaje, juntando lo seguido', async () => {
  const r = await esperar([BASE, BASE, [...BASE, m('c', 'Ana')], [...BASE, m('c', 'Ana'), m('d', 'Beto')]]);
  assert.equal(r.codigo, 0);
  assert.deepEqual(r.salida.nuevos.map((x) => x.id), ['c', 'd']);
  assert.equal(r.salida.ultimo, 'd');
});

test('con «desde» ignora lo ya visto, y lo tuyo no cuenta como respuesta', async () => {
  const visto = [...BASE, m('c', 'Ana')];
  const r = await esperar([visto, [...visto, m('d', 'Yo')], [...visto, m('d', 'Yo'), m('e', 'Ana')]], ['c']);
  assert.deepEqual(r.salida.nuevos.map((x) => x.id), ['e']);
});

test('un corte del servicio no la tumba; un chat que dejó de ser visible sí', async () => {
  assert.deepEqual((await esperar([500, BASE, [...BASE, m('c', 'Ana')]])).salida.nuevos.map((x) => x.id), ['c']);
  const r = await esperar([404]);
  assert.deepEqual([r.codigo, r.error.trim(), r.consultas], [1, 'fallo 404', 1]);
});

test('si nadie contesta, termina y lo dice', async () => {
  const r = await esperar([BASE], [], { AJOLOTE_ESPERA_MS: '100' });
  assert.equal(r.codigo, 0);
  assert.deepEqual([r.salida.nuevos, r.salida.ultimo], [[], 'b']);
});
