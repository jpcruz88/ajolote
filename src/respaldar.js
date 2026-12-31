// Respaldo diario de DATOS_DIR (mensajes, medios, reportes). Solo la parte pura: el nombre, qué entra y qué copias viejas borrar.
import { dirname, basename } from 'node:path';
import { dos } from './fechas.js';

const PATRON = /^datos-\d{4}-\d{2}-\d{2}\.tar\.gz$/;

export function nombreRespaldo(fecha) {
  return `datos-${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}.tar.gz`;
}

// Las credenciales no viajan en la copia: la clave del agente se crea sola y las de IA se vuelven a poner en el panel.
const SIN_RESPALDAR = ['clave-agente', 'claves-ia.json', 'clave-agente.tmp', 'claves-ia.json.tmp'];

export function argumentosTar(destino, datos) {
  return [...SIN_RESPALDAR.map((n) => `--exclude=${n}`), '-czf', destino, '-C', dirname(datos), basename(datos)];
}

// Las copias más viejas que las `conservar` más recientes. Lo que no parece un respaldo no se toca.
export function sobrantes(nombres, conservar) {
  const copias = nombres.filter((n) => PATRON.test(n)).sort();
  return copias.slice(0, Math.max(0, copias.length - conservar));
}
