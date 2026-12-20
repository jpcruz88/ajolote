// Último nombre conocido de cada grupo. WhatsApp limita las consultas de grupos (rate-overlimit) y en esos
// momentos la lista oficial no llega: sin este archivo, los grupos se quedarían sin nombre.
import { readFile, writeFile, rename } from 'node:fs/promises';

export function crearMemoriaGrupos({ archivo }) {
  // Recibe los grupos de la lista oficial (vacío si falló) y devuelve jid -> nombre de todos los recordados.
  return async function recordar(grupos = []) {
    const nombres = new Map(Object.entries(await readFile(archivo, 'utf8').then(JSON.parse).catch(() => ({}))));
    let cambio = false;
    for (const g of grupos) {
      if (typeof g?.id !== 'string' || !g.id.endsWith('@g.us') || !String(g.subject ?? '').trim()) continue;
      if (nombres.get(g.id) === g.subject) continue;
      nombres.set(g.id, g.subject);
      cambio = true;
    }
    if (cambio) {
      // Se escribe aparte y se renombra, para no dejar el archivo a medias; si falla, la lista sigue sirviendo.
      await writeFile(`${archivo}.tmp`, JSON.stringify(Object.fromEntries(nombres)))
        .then(() => rename(`${archivo}.tmp`, archivo))
        .catch((e) => console.error('no se pudieron guardar los nombres de grupos:', e.code ?? e.message));
    }
    return nombres;
  };
}
