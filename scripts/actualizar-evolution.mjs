// Revisa si hay una versión nueva de Evolution y la aplica (ver src/actualizar-evolution.js).
// Corre cada semana con launchd (scripts/local.resumen-evolution-update.plist) desde la copia donde vive
// docker-compose.yml. Uso manual: set -a; . ./.env; set +a; node scripts/actualizar-evolution.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { actualizar, publicarCompose, composeSinCambios } from '../src/actualizar-evolution.js';
import { leerConfig } from '../src/config.js';
import { crearClienteEvolution } from '../src/evolution.js';
import { avisarEnMac } from '../src/servidor.js';

const run = promisify(execFile);
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const archivo = join(raiz, 'docker-compose.yml');
const evolution = crearClienteEvolution(leerConfig(process.env).evolution);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const git = async (args) => (await run('git', args, { cwd: raiz })).stdout;
const limpio = await composeSinCambios({ git }).catch(() => false);

const resultado = await actualizar({
  leerCompose: () => readFile(archivo, 'utf8'),
  escribirCompose: (texto) => writeFile(archivo, texto),
  ultimaVersion: async () => {
    const r = await fetch('https://api.github.com/repos/evolution-foundation/evolution-api/releases/latest', {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
    return (await r.json()).tag_name; // la última estable: GitHub no cuenta las preliminares
  },
  existeImagen: (v) => run('docker', ['manifest', 'inspect', `evoapicloud/evolution-api:v${v}`]).then(() => true, () => false),
  ejecutar: (args) => run('docker', ['compose', ...args], { cwd: raiz }),
  // Evolution tarda en levantar: se espera hasta ~90 s a que conteste (con sesión abierta o cerrada).
  esperarListo: async () => {
    for (let i = 0; i < 18; i++) {
      await dormir(5000);
      if (await evolution.estadoConexion().then(() => true, () => false)) return true;
    }
    return false;
  },
  avisar: avisarEnMac,
  log: (t) => console.log(new Date().toISOString(), t),
});

if (resultado === 'actualizado') {
  // El cambio del compose se sube para que las demás copias del repo no se queden atrás.
  try {
    if (!limpio) avisarEnMac('Evolution se actualizó, pero el compose tenía cambios locales: súbelos a mano.');
    else if (await publicarCompose({ git }) === 'sin-subir') avisarEnMac('Evolution se actualizó, pero la copia tiene commits sin subir: súbelos a mano.');
  } catch (e) {
    console.error('no se pudo subir el cambio del compose:', e.message);
    avisarEnMac('Evolution se actualizó, pero no se pudo subir el cambio. Revisa el log del actualizador.');
  }
}
