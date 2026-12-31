import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearAdmision, crearServidorHttp } from '../src/servidor.js';
import { crearVerificadorAccess } from '../src/access.js';
import { leerConfig } from '../src/config.js';
import { publicarCompose, composeSinCambios } from '../src/actualizar-evolution.js';
import { argumentosTar } from '../src/respaldar.js';

const run = promisify(execFile);
const MIB = 1024 * 1024;

const LOCAL = '127.0.0.1:3100';
const PUBLICO = 'panel.ejemplo.com';

async function conServidor(opciones, fn) {
  const llamadas = [];
  const manejar = opciones.manejar ?? (async (p) => (llamadas.push(p), { estado: 200, cuerpo: { ok: true } }));
  const servidor = crearServidorHttp({ ...opciones, manejar });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  try {
    await fn(servidor.address().port, llamadas);
  } finally {
    servidor.closeAllConnections();
    await new Promise((r) => servidor.close(r));
  }
}

// Manda solo las cabeceras (y lo que se indique): así se ve qué contesta el servidor sin haber recibido el cuerpo.
function pedir(port, { ruta = '/cosa', cabeceras = {}, cuerpo, declarado } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { 'content-type': 'application/json', ...cabeceras, ...(declarado ? { 'content-length': String(declarado) } : {}) };
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: ruta, headers }, (res) => {
      let texto = '';
      res.on('data', (c) => (texto += c));
      res.on('end', () => { resolve({ estado: res.statusCode, texto }); req.destroy(); });
    });
    req.on('error', reject);
    if (declarado) req.flushHeaders();
    else req.end(cuerpo ?? '{}');
  });
}

const admision = (access) => crearAdmision({ secreto: 'secreto', hosts: [LOCAL, PUBLICO], publicos: [PUBLICO], access });

test('el webhook sin apikey se rechaza antes de leer el cuerpo', async () => {
  await conServidor({ admitir: admision() }, async (port, llamadas) => {
    const r = await pedir(port, { ruta: '/webhook/evolution', declarado: 50 * MIB });
    assert.equal(r.estado, 401);
    assert.equal(llamadas.length, 0);
  });
});

test('un host ajeno se rechaza antes de leer el cuerpo', async () => {
  await conServidor({ admitir: admision() }, async (port, llamadas) => {
    const r = await pedir(port, { cabeceras: { host: 'otro.ejemplo.com' }, declarado: 1000 });
    assert.equal(r.estado, 403);
    assert.equal(llamadas.length, 0);
  });
});

test('el dominio público exige la sesión de Access y el local no', async () => {
  const access = async (cabeceras) => cabeceras['cf-access-jwt-assertion'] === 'buena';
  await conServidor({ admitir: admision(access) }, async (port, llamadas) => {
    assert.equal((await pedir(port, { cabeceras: { host: PUBLICO }, declarado: 1000 })).estado, 403);
    assert.equal((await pedir(port, { ruta: '/webhook/evolution', cabeceras: { host: PUBLICO, apikey: 'secreto' }, declarado: 1000 })).estado, 403);
    assert.equal(llamadas.length, 0);
    assert.equal((await pedir(port, { cabeceras: { host: PUBLICO, 'cf-access-jwt-assertion': 'buena' } })).estado, 200);
    assert.equal((await pedir(port, { cabeceras: { host: LOCAL } })).estado, 200);
  });
});

test('solo el webhook autenticado puede mandar cuerpos grandes', async () => {
  await conServidor({ admitir: admision() }, async (port, llamadas) => {
    assert.equal((await pedir(port, { cabeceras: { host: LOCAL }, declarado: 2 * MIB })).estado, 413);
    const grande = JSON.stringify({ x: 'a'.repeat(2 * MIB) });
    const r = await pedir(port, { ruta: '/webhook/evolution', cabeceras: { apikey: 'secreto' }, cuerpo: grande });
    assert.equal(r.estado, 200);
    assert.equal(llamadas.length, 1);
  });
});

test('un cliente que corta a media subida no deja rechazos sin manejar', async () => {
  await conServidor({ admitir: admision() }, async (port, llamadas) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/cosa', headers: { host: LOCAL, 'content-type': 'application/json', 'content-length': '100' } });
    req.on('error', () => {});
    req.write('{"a":');
    await new Promise((r) => setTimeout(r, 50));
    req.destroy();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(llamadas.length, 0);
    assert.equal((await pedir(port, { cabeceras: { host: LOCAL } })).estado, 200);
  });
});

test('un error inesperado no enseña su detalle al cliente ni el mensaje en el log', async (t) => {
  const anotado = [];
  t.mock.method(console, 'error', (...a) => anotado.push(a.join(' ')));
  const manejar = async () => { throw new Error('detalle privado en /ruta/interna'); };
  await conServidor({ manejar }, async (port) => {
    const r = await pedir(port);
    assert.equal(r.estado, 500);
    assert.doesNotMatch(r.texto, /detalle|ruta/);
    const { ref } = JSON.parse(r.texto);
    assert.ok(ref);
    assert.ok(anotado.some((l) => l.includes(ref)));
    assert.ok(!anotado.join('\n').includes('detalle privado'));
  });
});

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const AHORA = Date.UTC(2026, 0, 10);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (datos = {}, cabecera = {}, llave = privateKey) => {
  const base = `${b64({ alg: 'RS256', kid: 'k1', ...cabecera })}.${b64({ iss: 'https://equipo.cloudflareaccess.com', aud: ['aud-1'], exp: AHORA / 1000 + 60, ...datos })}`;
  return `${base}.${sign('RSA-SHA256', Buffer.from(base), llave).toString('base64url')}`;
};
const verificador = (fetchFn = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) })) =>
  crearVerificadorAccess({ equipo: 'equipo', aud: 'aud-1', fetchFn, ahora: () => AHORA });

test('Access: acepta solo un token firmado, vigente y de esta aplicación', async () => {
  const access = verificador();
  const con = (t) => access({ 'cf-access-jwt-assertion': t });
  assert.equal(await con(token()), true);
  assert.equal(await con(token({ aud: ['otra'] })), false);
  assert.equal(await con(token({ iss: 'https://ajeno.cloudflareaccess.com' })), false);
  assert.equal(await con(token({ exp: AHORA / 1000 - 1 })), false);
  assert.equal(await con(token({}, { alg: 'none' })), false);
  assert.equal(await con(token({}, { kid: 'desconocida' })), false);
  assert.equal(await con(token({}, {}, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey)), false);
  assert.equal(await con('no-es-un-token'), false);
  assert.equal(await access({}), false);
});

test('Access: sin llaves no deja pasar, y las que ya tiene no se vuelven a pedir', async () => {
  assert.equal(await verificador(async () => { throw new Error('sin red'); })({ 'cf-access-jwt-assertion': token() }), false);
  let veces = 0;
  const access = verificador(async () => (veces++, { ok: true, json: async () => ({ keys: [jwk] }) }));
  await access({ 'cf-access-jwt-assertion': token() });
  await access({ 'cf-access-jwt-assertion': token() });
  await access({ 'cf-access-jwt-assertion': token({}, { kid: 'desconocida' }) });
  assert.equal(veces, 1);
});

test('Access: peticiones simultáneas con la caché fría esperan las mismas llaves', async () => {
  let veces = 0;
  const access = verificador(async () => {
    veces++;
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  });
  const con = () => access({ 'cf-access-jwt-assertion': token() });
  assert.deepEqual(await Promise.all([con(), con(), con()]), [true, true, true]);
  assert.equal(veces, 1);
});

test('Access: si falla la petición de llaves, el siguiente intento las vuelve a pedir', async () => {
  let veces = 0;
  const access = verificador(async () => {
    if (++veces === 1) throw new Error('sin red');
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  });
  assert.equal(await access({ 'cf-access-jwt-assertion': token() }), false);
  assert.equal(await access({ 'cf-access-jwt-assertion': token() }), true);
});

test('Access: el nombre del equipo vale escrito con mayúsculas', async () => {
  const access = crearVerificadorAccess({ equipo: 'Equipo', aud: 'aud-1', ahora: () => AHORA, fetchFn: async () => ({ ok: true, json: async () => ({ keys: [jwk] }) }) });
  assert.equal(await access({ 'cf-access-jwt-assertion': token() }), true);
});

const BASE = { SECRETO_WEBHOOK: 's', EVOLUTION_API_URL: 'u', EVOLUTION_API_KEY: 'k', EVOLUTION_INSTANCE: 'i' };

test('la configuración de Access va completa o no va', () => {
  assert.equal(leerConfig(BASE).access, null);
  assert.deepEqual(leerConfig({ ...BASE, CF_ACCESS_EQUIPO: 'equipo', CF_ACCESS_AUD: 'aud-1' }).access, { equipo: 'equipo', aud: 'aud-1' });
  assert.throws(() => leerConfig({ ...BASE, CF_ACCESS_EQUIPO: 'equipo' }), /CF_ACCESS_AUD/);
  assert.throws(() => leerConfig({ ...BASE, CF_ACCESS_AUD: 'aud-1' }), /CF_ACCESS_EQUIPO/);
});

async function repoConRemoto(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'publicar-'));
  const remoto = join(dir, 'remoto.git');
  const copia = join(dir, 'copia');
  const git = async (args, cwd = copia) => (await run('git', args, { cwd })).stdout;
  try {
    await run('git', ['init', '--bare', '-b', 'main', remoto]);
    await run('git', ['clone', remoto, copia]);
    await git(['config', 'user.name', 'Prueba']);
    await git(['config', 'user.email', 'prueba@ejemplo.com']);
    await writeFile(join(copia, 'docker-compose.yml'), 'v1\n');
    await writeFile(join(copia, 'otro.txt'), 'a\n');
    await git(['add', '.']);
    await git(['commit', '-m', 'inicio']);
    await git(['push', '-u', 'origin', 'main']);
    await fn({ git, copia, enRemoto: () => git(['log', '--format=%s', 'main'], remoto), archivos: () => git(['show', '--name-only', '--format=', 'HEAD']) });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('el actualizador sube solo el compose, aunque haya otra cosa preparada', async () => {
  await repoConRemoto(async ({ git, copia, enRemoto, archivos }) => {
    await writeFile(join(copia, 'docker-compose.yml'), 'v2\n');
    await writeFile(join(copia, 'otro.txt'), 'cambio privado\n');
    await git(['add', 'otro.txt']);
    assert.equal(await publicarCompose({ git }), 'subido');
    assert.equal((await archivos()).trim(), 'docker-compose.yml');
    assert.match(await enRemoto(), /chore\(evolution\)/);
  });
});

test('el actualizador no sube nada si la copia tiene commits sin subir', async () => {
  await repoConRemoto(async ({ git, copia, enRemoto }) => {
    await writeFile(join(copia, 'otro.txt'), 'local\n');
    await git(['commit', '-am', 'trabajo local']);
    await writeFile(join(copia, 'docker-compose.yml'), 'v2\n');
    assert.equal(await publicarCompose({ git }), 'sin-subir');
    assert.equal((await enRemoto()).trim(), 'inicio');
  });
});

test('el actualizador sabe si el compose tenía cambios antes de tocarlo', async () => {
  await repoConRemoto(async ({ git, copia }) => {
    assert.equal(await composeSinCambios({ git }), true);
    await writeFile(join(copia, 'otro.txt'), 'no cuenta\n');
    assert.equal(await composeSinCambios({ git }), true);
    await writeFile(join(copia, 'docker-compose.yml'), 'ajuste a mano\n');
    assert.equal(await composeSinCambios({ git }), false);
    await git(['add', 'docker-compose.yml']);
    assert.equal(await composeSinCambios({ git }), false);
  });
});

test('el respaldo lleva los chats pero no las credenciales', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'respaldo-'));
  const datos = join(dir, 'datos');
  try {
    await mkdir(datos);
    for (const n of ['chat.jsonl', 'clave-agente', 'claves-ia.json', 'clave-agente.tmp', 'claves-ia.json.tmp']) await writeFile(join(datos, n), 'x');
    const copia = join(dir, 'copia.tar.gz');
    await run('tar', argumentosTar(copia, datos));
    const { stdout } = await run('tar', ['-tzf', copia]);
    assert.match(stdout, /datos\/chat\.jsonl/);
    assert.doesNotMatch(stdout, /clave/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
