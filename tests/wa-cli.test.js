// El comando que usa la skill. Datos ficticios.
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
const PELIGROSO = 'va; $(touch /no) `x` "y" \'z\'';

function correr(args, { entrada = '', env }) {
  return new Promise((resolver) => {
    const p = spawn(process.execPath, [WA, ...args], { env: { ...process.env, ...env } });
    let salida = '';
    let error = '';
    p.stdout.on('data', (d) => { salida += d; });
    p.stderr.on('data', (d) => { error += d; });
    p.on('close', (codigo) => resolver({ codigo, salida, error }));
    p.stdin.end(entrada);
  });
}

async function conServidor(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'wa-'));
  const pedidos = [];
  const s = createServer(async (req, res) => {
    let cuerpo = '';
    for await (const t of req) cuerpo += t;
    pedidos.push({ metodo: req.method, ruta: req.url, clave: req.headers['x-clave-agente'], cuerpo: cuerpo ? JSON.parse(cuerpo) : undefined });
    const falta = req.url.includes('otro');
    res.writeHead(falta ? 404 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(falta ? { error: 'Ese chat no está visible para el agente' } : { ok: true }));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  await writeFile(join(dir, 'clave'), 'clave-buena\n');
  const env = { GANDALF_URL: `http://127.0.0.1:${s.address().port}`, GANDALF_CLAVE_ARCHIVO: join(dir, 'clave'), GANDALF_SERVIDOR: '' };
  try { await fn({ dir, env, pedidos }); } finally { s.close(); await rm(dir, { recursive: true, force: true }); }
}

test('cada orden llama a su ruta con la clave; el borrador lee su texto por la entrada', () => conServidor(async ({ env, pedidos }) => {
  assert.deepEqual(JSON.parse((await correr(['chats'], { env })).salida), { ok: true });
  await correr(['chat', CHAT, '20'], { env });
  await correr(['buscar', 'el', 'reporte'], { env });
  await correr(['estilo', CHAT], { env });
  await correr(['borrador', CHAT], { env, entrada: JSON.stringify({ texto: PELIGROSO, motivo: 'm' }) });
  const q = `chat=${encodeURIComponent(CHAT)}`;
  assert.deepEqual(pedidos.map((p) => [p.metodo, p.ruta]), [['GET', '/agente/chats'], ['GET', `/agente/chat?${q}&n=20`], ['GET', '/agente/buscar?q=el+reporte'], ['GET', `/agente/estilo?${q}`], ['POST', '/agente/borrador']]);
  assert.ok(pedidos.every((p) => p.clave === 'clave-buena'));
  assert.deepEqual(pedidos[4].cuerpo, { chat: CHAT, texto: PELIGROSO, motivo: 'm' });
}));

test('un error del servicio y una orden desconocida salen con código 1', () => conServidor(async ({ env, pedidos }) => {
  const r = await correr(['chat', 'otro'], { env });
  assert.deepEqual([r.codigo, r.error.trim()], [1, 'Ese chat no está visible para el agente']);
  assert.equal((await correr(['nada', CHAT], { env })).codigo, 1);
  assert.equal(pedidos.length, 1);
}));

test('enviar lee su texto por la entrada y llama a la ruta de envío', () => conServidor(async ({ env, pedidos }) => {
  await correr(['enviar', CHAT], { env, entrada: JSON.stringify({ texto: PELIGROSO, responde: 'm1' }) });
  assert.deepEqual([pedidos[0].ruta, pedidos[0].cuerpo], ['/agente/enviar', { chat: CHAT, texto: PELIGROSO, responde: 'm1' }]);
}));

test('borrar manda el chat y el id del mensaje', () => conServidor(async ({ env, pedidos }) => {
  await correr(['borrar', CHAT, 'm3'], { env });
  assert.deepEqual([pedidos[0].metodo, pedidos[0].ruta, pedidos[0].cuerpo], ['POST', '/agente/borrar', { chat: CHAT, mensaje: 'm3' }]);
}));

test('con el servicio en otro equipo el texto viaja por la entrada, nunca en la orden de ssh', () => conServidor(async ({ dir, env }) => {
  const ssh = join(dir, 'ssh');
  await writeFile(ssh, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/stdin"\necho '{"ok":1}'\n`);
  await chmod(ssh, 0o755);
  const r = await correr(['borrador', CHAT], { env: { ...env, GANDALF_SERVIDOR: 'yo@equipo', PATH: `${dir}:${process.env.PATH}` }, entrada: JSON.stringify({ texto: PELIGROSO }) });
  assert.equal(r.codigo, 0);
  assert.deepEqual((await readFile(join(dir, 'args'), 'utf8')).trim().split('\n'), ['-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=60', 'yo@equipo', 'node resumen-whatsapp/skill/whatsapp/wa.mjs --entrada']);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'stdin'), 'utf8')), { args: ['borrador', CHAT], entrada: JSON.stringify({ texto: PELIGROSO }) });
}));
