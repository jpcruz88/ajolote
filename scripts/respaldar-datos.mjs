// Copia comprimida de DATOS_DIR en RESPALDO_DIR (por omisión ~/Respaldos/resumen-whatsapp) y borra las más viejas.
// Corre cada día con launchd (scripts/local.resumen-respaldo.plist). Uso manual: set -a; . ./.env; set +a; node scripts/respaldar-datos.mjs
import { mkdir, readdir, rename, rm, chmod } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { leerConfig } from '../src/config.js';
import { nombreRespaldo, sobrantes } from '../src/respaldar.js';
import { avisarEnMac } from '../src/servidor.js';

const run = promisify(execFile);
const CONSERVAR = 14;

try {
  const datos = resolve(leerConfig(process.env).datosDir);
  const destino = process.env.RESPALDO_DIR || join(homedir(), 'Respaldos', 'resumen-whatsapp');
  await mkdir(destino, { recursive: true, mode: 0o700 });
  await chmod(destino, 0o700); // son chats privados: solo tu usuario
  const final = join(destino, nombreRespaldo(new Date()));
  const parcial = `${final}.parcial`;
  await run('tar', ['-czf', parcial, '-C', dirname(datos), basename(datos)]);
  await run('tar', ['-tzf', parcial]); // si no se puede leer de vuelta, no vale como respaldo
  await rename(parcial, final);
  for (const viejo of sobrantes(await readdir(destino), CONSERVAR)) await rm(join(destino, viejo));
  console.log(new Date().toISOString(), 'respaldo listo:', final);
} catch (e) {
  console.error(new Date().toISOString(), 'respaldo fallido:', e.message);
  avisarEnMac('El respaldo diario de Resumen de WhatsApp falló. Revisa ~/Library/Logs/resumen-respaldo.log');
  process.exitCode = 1;
}
