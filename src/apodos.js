// Nombres puestos a mano para personas y grupos. WhatsApp solo entrega el nombre de perfil de cada quien, no cómo
// lo guardaste en tu agenda: aquí se corrige. Se guardan en datos/ (fuera del repo) con permisos privados.
import { readFileSync } from 'node:fs';
import { writeFile, rename, chmod } from 'node:fs/promises';

const entradaInvalida = (mensaje) => Object.assign(new Error(mensaje), { entrada: true });
const JID = /^\d{5,30}@(s\.whatsapp\.net|lid|g\.us)$/;
const MAX_NOMBRE = 60;

export function crearApodos({ archivo }) {
  let guardados = {};
  try { guardados = JSON.parse(readFileSync(archivo, 'utf8')); } catch { /* aún no hay archivo */ }
  let cola = Promise.resolve();

  function persistir() {
    cola = cola.catch(() => {}).then(async () => {
      await writeFile(`${archivo}.tmp`, JSON.stringify(guardados), { mode: 0o600 });
      await chmod(`${archivo}.tmp`, 0o600);
      await rename(`${archivo}.tmp`, archivo);
    });
    return cola;
  }

  return {
    mapa: () => new Map(Object.entries(guardados)),
    // Un nombre vacío quita el apodo.
    async poner(jid, nombre) {
      if (typeof jid !== 'string' || !JID.test(jid)) throw entradaInvalida('Ese contacto no es válido');
      const limpio = typeof nombre === 'string' ? nombre.trim() : '';
      if (limpio.length > MAX_NOMBRE) throw entradaInvalida(`El nombre puede tener hasta ${MAX_NOMBRE} caracteres`);
      if (limpio) guardados[jid] = limpio;
      else delete guardados[jid];
      await persistir();
    },
  };
}
