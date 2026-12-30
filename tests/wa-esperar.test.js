// «esperar»: el agente lo deja en segundo plano y termina cuando alguien contesta. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WA = fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url));
const CHAT = '55000001@s.whatsapp.net';
const m = (id, quien, texto = id) => ({ id, quien, texto });

// `vueltas` es lo que el servicio contesta en cada consulta; la última se repite.
async function esperar(vueltas, args = [], extra = {}, ordenes = []) {
  const dir = await mkdtemp(join(tmpdir(), 'wa-esperar-'));
  let n = 0;
  let pedidas = 0;
  const s = createServer((req, res) => {
    if (req.url === '/agente/ordenes') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ordenes: ordenes[pedidas++] ?? [] }));
    }
    const v = vueltas[Math.min(n++, vueltas.length - 1)];
    res.writeHead(typeof v === 'number' ? v : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(typeof v === 'number' ? { error: `fallo ${v}` } : { chat: CHAT, nombre: 'Equipo', mensajes: v }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'k');
  const env = { ...process.env, GANDALF_URL: `http://127.0.0.1:${s.address().port}`, GANDALF_CLAVE_ARCHIVO: join(dir, 'clave'), GANDALF_SERVIDOR: '', GANDALF_INTERVALO_MS: '10', GANDALF_ESPERA_MS: '2000', ...extra };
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
  const r = await esperar([BASE], [], { GANDALF_ESPERA_MS: '100' });
  assert.equal(r.codigo, 0);
  assert.deepEqual([r.salida.nuevos, r.salida.ultimo], [[], 'b']);
});

const ORDEN = { chat: CHAT, id: 'z', orden: 'revisa' };

test('mientras espera respuestas también recibe las órdenes del dueño', async () => {
  const r = await esperar([BASE], [], {}, [[], [], [ORDEN]]);
  assert.equal(r.codigo, 0);
  assert.deepEqual([r.salida.ordenes, r.salida.nuevos, r.salida.ultimo], [[ORDEN], [], 'b']);
});

// Con el servicio en otro equipo, cada vuelta es una conexión corta: si se corta, no queda nada corriendo allí.
async function porSsh(respuestas) {
  const dir = await mkdtemp(join(tmpdir(), 'wa-ssh-'));
  const registro = join(dir, 'registro');
  const casos = respuestas.map((r, i) => `${i === respuestas.length - 1 ? '*' : i + 1}) printf '%s' '${r}';;`).join('\n');
  await writeFile(join(dir, 'ssh'), `#!/bin/sh\ncat >> '${registro}'\necho >> '${registro}'\ncase $(wc -l < '${registro}' | tr -d ' ') in\n${casos}\nesac\n`);
  await chmod(join(dir, 'ssh'), 0o755);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GANDALF_SERVIDOR: 'otro-equipo', GANDALF_INTERVALO_MS: '10', GANDALF_ESPERA_MS: '5000' };
  try {
    const r = await new Promise((resolver) => {
      const p = spawn(process.execPath, [WA, 'esperar', CHAT], { env });
      let salida = '';
      let error = '';
      p.stdout.on('data', (d) => { salida += d; });
      p.stderr.on('data', (d) => { error += d; });
      p.on('close', (codigo) => resolver({ codigo, salida, error }));
    });
    const pedidos = (await readFile(registro, 'utf8')).trim().split('\n').map((l) => JSON.parse(l).args);
    return { ...r, pedidos };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('por ssh no deja esperas corriendo en el otro equipo', async () => {
  const sin = JSON.stringify({ mensajes: BASE, ordenes: [] });
  const con = JSON.stringify({ mensajes: BASE, ordenes: [ORDEN] });
  const r = await porSsh([sin, con]);
  assert.deepEqual([r.codigo, JSON.parse(r.salida).ordenes], [0, [ORDEN]]);
  assert.deepEqual(r.pedidos, [['esperar-ahora', CHAT], ['esperar-ahora', CHAT]]);
});

test('por ssh, un chat que dejó de ser visible termina la espera', async () => {
  const r = await porSsh([JSON.stringify({ fatal: 'Ese chat no está visible' })]);
  assert.deepEqual([r.codigo, r.error.trim(), r.pedidos.length], [1, 'Ese chat no está visible', 1]);
});

// Lo que corre en el otro equipo: una sola consulta, nunca una espera.
async function reenviado(args, responder) {
  const dir = await mkdtemp(join(tmpdir(), 'wa-remoto-'));
  const rutas = [];
  const s = createServer((req, res) => { rutas.push(req.url); const [estado, cuerpo] = responder(req.url); res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(cuerpo)); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'k');
  try {
    const r = await new Promise((resolver) => {
      const p = spawn(process.execPath, [WA, '--entrada'], { env: { ...process.env, GANDALF_URL: `http://127.0.0.1:${s.address().port}`, GANDALF_CLAVE_ARCHIVO: join(dir, 'clave') } });
      let salida = '';
      p.stdout.on('data', (d) => { salida += d; });
      p.on('close', (codigo) => resolver({ codigo, salida }));
      p.stdin.end(JSON.stringify({ args, entrada: '' }));
    });
    return { ...r, rutas };
  } finally {
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test('en el otro equipo «esperar-ahora» junta mensajes y órdenes en una consulta', async () => {
  const r = await reenviado(['esperar-ahora', CHAT], (url) => [200, url === '/agente/ordenes' ? { ordenes: [ORDEN] } : { mensajes: BASE }]);
  assert.deepEqual(JSON.parse(r.salida), { mensajes: BASE, ordenes: [ORDEN] });
  const no = await reenviado(['esperar-ahora', CHAT], () => [404, { error: 'no visible' }]);
  assert.deepEqual([JSON.parse(no.salida), no.rutas.length], [{ fatal: 'no visible' }, 1]);
});

test('el otro equipo se niega a quedarse esperando', async () => {
  for (const args of [['esperar', CHAT], ['ordenes']]) {
    const r = await reenviado(args, () => [200, { mensajes: BASE, ordenes: [] }]);
    assert.deepEqual([r.codigo, r.rutas.length], [1, 0]);
  }
});
