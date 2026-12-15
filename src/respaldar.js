// Respaldo diario de DATOS_DIR (mensajes, medios, reportes). Solo la parte pura: el nombre y qué copias viejas borrar.
const PATRON = /^datos-\d{4}-\d{2}-\d{2}\.tar\.gz$/;
const dos = (n) => String(n).padStart(2, '0');

export function nombreRespaldo(fecha) {
  return `datos-${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}.tar.gz`;
}

// Las copias más viejas que las `conservar` más recientes. Lo que no parece un respaldo no se toca.
export function sobrantes(nombres, conservar) {
  const copias = nombres.filter((n) => PATRON.test(n)).sort();
  return copias.slice(0, Math.max(0, copias.length - conservar));
}
