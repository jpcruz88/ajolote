// Conversaciones de «Preguntar», guardadas en datos/ (de este equipo no salen). Cada una tiene un título
// (su primera pregunta) y sus preguntas con respuesta y fuentes. Se conservan las más recientes.
import { readFile, writeFile, rename, chmod } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export const MAX_CONVERSACIONES = 50;
const MAX_MENSAJES = 200;
const LARGO_TITULO = 60;

export function crearConversaciones({ archivo, ahora = () => new Date(), nuevoId = randomUUID }) {
  let cola = Promise.resolve();
  const leer = async () => {
    try { const v = JSON.parse(await readFile(archivo, 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  // Las escrituras se hacen una tras otra: dos preguntas casi a la vez no se pisan.
  const modificar = (cambio) => {
    const turno = cola.catch(() => {}).then(async () => {
      const todas = await leer();
      const resultado = cambio(todas);
      const recientes = todas.sort((a, b) => b.actualizado.localeCompare(a.actualizado)).slice(0, MAX_CONVERSACIONES);
      await writeFile(`${archivo}.tmp`, JSON.stringify(recientes), { mode: 0o600 });
      await chmod(`${archivo}.tmp`, 0o600);
      await rename(`${archivo}.tmp`, archivo);
      return resultado;
    });
    cola = turno;
    return turno;
  };

  return {
    async listar() {
      return (await leer()).sort((a, b) => b.actualizado.localeCompare(a.actualizado))
        .map((c) => ({ id: c.id, titulo: c.titulo, actualizado: c.actualizado, total: c.mensajes.length }));
    },
    async obtener(id) {
      return (await leer()).find((c) => c.id === id) ?? null;
    },
    agregar({ id, pregunta, respuesta, fuentes }) {
      return modificar((todas) => {
        const ahoraIso = ahora().toISOString();
        let c = id ? todas.find((x) => x.id === id) : null;
        if (!c) {
          c = { id: nuevoId(), titulo: pregunta.length > LARGO_TITULO ? `${pregunta.slice(0, LARGO_TITULO)}…` : pregunta, creado: ahoraIso, mensajes: [] };
          todas.push(c);
        }
        c.mensajes = [...c.mensajes, { pregunta, respuesta, fuentes }].slice(-MAX_MENSAJES);
        c.actualizado = ahoraIso;
        return c;
      });
    },
    borrar(id) {
      return modificar((todas) => {
        const i = todas.findIndex((c) => c.id === id);
        if (i >= 0) todas.splice(i, 1);
      });
    },
  };
}
