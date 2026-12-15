// Transcribe audios en este equipo con whisper.cpp (whisper-cli) y ffmpeg: sin enviar el audio a ningún servicio
// y sin costo. Es opcional: se activa con WHISPER_MODEL (ruta del modelo ggml).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const SIN_VOZ = '[audio sin voz]';

const CANDIDATOS = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'];

// launchd arranca con un PATH mínimo, así que se buscan rutas conocidas en vez de confiar en el PATH.
export function buscarWhisper({ existe = existsSync, env = process.env } = {}) {
  return [env.WHISPER_BIN, ...CANDIDATOS].filter(Boolean).find((ruta) => existe(ruta)) ?? null;
}

// Argumentos separados, sin shell: los nombres de archivo nunca se interpretan como comandos.
function ejecutarPrograma(programa, args, timeoutMs = 5 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    execFile(programa, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error(`${programa.split('/').pop()} falló: ${String(error.message).slice(0, 160)}`));
      else resolve(stdout);
    });
  });
}

// Whisper escribe marcas como [BLANK_AUDIO] o [Música] donde no hay voz.
const MARCAS = /\[[^\]\n]*\]|\([^)\n]*\)/g;

function limpiar(salida) {
  return String(salida ?? '').replace(MARCAS, ' ').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
}

// Devuelve transcribir({ ruta }) -> texto. Corre a lo más `simultaneos` audios a la vez: cada ejecución carga el
// modelo (más de 1 GB) en memoria.
export function crearWhisperLocal({ modelo, whisper, ffmpeg, idioma = 'es', simultaneos = 1, ejecutar = ejecutarPrograma, carpetaTmp = tmpdir() }) {
  let activos = 0;
  const espera = [];
  const turno = () => (activos < simultaneos
    ? (activos++, Promise.resolve())
    : new Promise((resolve) => espera.push(resolve)));
  const liberar = () => { const siguiente = espera.shift(); if (siguiente) siguiente(); else activos--; };

  return async function transcribir({ ruta }) {
    await turno();
    const dir = await mkdtemp(join(carpetaTmp, 'whisper-')).catch((e) => { liberar(); throw e; });
    try {
      const wav = join(dir, 'audio.wav');
      await ejecutar(ffmpeg, ['-v', 'error', '-y', '-i', ruta, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
      const salida = await ejecutar(whisper, ['-m', modelo, '-l', idioma, '-nt', '-np', '-f', wav]);
      return limpiar(salida) || SIN_VOZ;
    } finally {
      await rm(dir, { recursive: true, force: true });
      liberar();
    }
  };
}
