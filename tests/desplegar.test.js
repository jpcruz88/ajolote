// El script de despliegue contra un repositorio de mentira, con `ssh` y `launchctl` falsos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile, copyFile, chmod } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/desplegar.sh', import.meta.url));

async function montar() {
  const raiz = await mkdtemp(join(tmpdir(), 'desplegar-'));
  const repo = join(raiz, 'repo');
  const bin = join(raiz, 'bin');
  const registro = join(raiz, 'llamadas.txt');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: raiz, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.com', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.com' };
  delete env.DESPLEGAR_EN;
  delete env.DESTINO;
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { env, stdio: 'pipe' });
  await mkdir(join(repo, 'scripts'), { recursive: true });
  await mkdir(bin);
  for (const nombre of ['ssh', 'launchctl', 'curl']) {
    const fin = nombre === 'curl' ? 'exit ${CURL_SALE:-0}\n' : '';
    await writeFile(join(bin, nombre), `#!/bin/sh\necho "${nombre} $*" >> "${registro}"\n${fin}`);
    await chmod(join(bin, nombre), 0o755);
  }
  await copyFile(SCRIPT, join(repo, 'scripts', 'desplegar.sh'));
  await chmod(join(repo, 'scripts', 'desplegar.sh'), 0o755);
  await writeFile(join(repo, 'package.json'), '{"scripts":{"test":"true"}}');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(raiz, 'origen.git')], { env });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'uno');
  git(repo, 'remote', 'add', 'origin', join(raiz, 'origen.git'));
  git(repo, 'push', '-q', 'origin', 'main');
  execFileSync('git', ['clone', '-q', join(raiz, 'origen.git'), join(raiz, 'resumen-whatsapp')], { env });
  const desplegar = (extra = {}) => spawnSync(join(repo, 'scripts', 'desplegar.sh'), { env: { ...env, ...extra }, encoding: 'utf8' });
  const llamadas = () => readFile(registro, 'utf8').catch(() => '');
  return { raiz, repo, git, desplegar, llamadas, limpiar: () => rm(raiz, { recursive: true, force: true }) };
}
const con = (fn) => async () => { const m = await montar(); try { await fn(m); } finally { await m.limpiar(); } };

test('sin servidor configurado actualiza la copia local y reinicia el servicio', con(async ({ desplegar, llamadas }) => {
  const r = desplegar();
  assert.equal(r.status, 0, r.stderr);
  assert.match(await llamadas(), /^launchctl kickstart -k gui\/\d+\/local\.resumen-whatsapp$/m);
  assert.doesNotMatch(await llamadas(), /^ssh/m);
}));

test('con servidor en la configuración de git despliega allí por ssh y no toca esta máquina', con(async ({ repo, git, desplegar, llamadas }) => {
  git(repo, 'config', 'gandalf.servidor', 'alguien@otra.local');
  const r = desplegar();
  assert.equal(r.status, 0, r.stderr);
  const hechas = await llamadas();
  assert.match(hechas, /^ssh .*alguien@otra\.local .*resumen-whatsapp.*merge -q --ff-only [0-9a-f]{40}.*launchctl kickstart -k.*curl .*127\.0\.0\.1:3100/ms);
  assert.doesNotMatch(hechas, /^launchctl/m);
}));

test('con cambios sin commit no llama a nadie, y un servidor que parece una opción se rechaza', con(async ({ repo, desplegar, llamadas }) => {
  assert.notEqual(desplegar({ DESPLEGAR_EN: '-oProxyCommand=x' }).status, 0);
  await writeFile(join(repo, 'nuevo.txt'), 'x');
  assert.notEqual(desplegar({ DESPLEGAR_EN: 'alguien@otra.local' }).status, 0);
  assert.equal(await llamadas(), '');
}));

test('si el servicio no responde tras reiniciar, lo dice y sale con error', con(async ({ desplegar, llamadas }) => {
  const r = desplegar({ CURL_SALE: '7' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no responde/);
  assert.doesNotMatch(r.stdout, /Desplegado/);
  assert.match(await llamadas(), /^curl .*http:\/\/127\.0\.0\.1:3100\/$/m);
}));

test('despliega el commit que probó, aunque main avance mientras corren las pruebas', con(async ({ raiz, repo, git, desplegar }) => {
  // La «prueba» del repositorio de mentira sube otro commit a main desde otra copia.
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { test: `git clone -q ${join(raiz, 'origen.git')} ${join(raiz, 'ajena')} && git -C ${join(raiz, 'ajena')} commit -q --allow-empty -m dos && git -C ${join(raiz, 'ajena')} push -q` } }));
  git(repo, 'commit', '-qam', 'prueba que mueve main');
  git(repo, 'push', '-q', 'origin', 'main');
  const probado = git(repo, 'rev-parse', 'HEAD').toString();
  const r = desplegar();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git(join(raiz, 'resumen-whatsapp'), 'rev-parse', 'HEAD').toString(), probado);
}));
