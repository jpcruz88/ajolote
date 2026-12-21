// Claves de los proveedores de IA, puestas desde el panel. Se guardan en datos/ (fuera del repo) con permisos
// privados. La clave del panel manda; si no hay, se usa la del entorno (.env), que sigue valiendo como respaldo.
import { readFileSync } from 'node:fs';
import { writeFile, rename, chmod } from 'node:fs/promises';
import { PROVEEDORES } from './ia.js';

const entradaInvalida = (mensaje) => Object.assign(new Error(mensaje), { entrada: true });

// Sin espacios ni saltos de línea: la clave va en un encabezado HTTP.
const FORMA_CLAVE = /^[\w.\-~+/=:]{10,300}$/;

export function crearClaves({ archivo, entorno = {} }) {
  let guardadas = {};
  try { guardadas = JSON.parse(readFileSync(archivo, 'utf8')); } catch { /* aún no hay archivo */ }
  let cola = Promise.resolve();

  function persistir() {
    cola = cola.catch(() => {}).then(async () => {
      await writeFile(`${archivo}.tmp`, JSON.stringify(guardadas), { mode: 0o600 });
      await chmod(`${archivo}.tmp`, 0o600);
      await rename(`${archivo}.tmp`, archivo);
    });
    return cola;
  }

  function verificarId(id) {
    if (!PROVEEDORES.includes(id)) throw entradaInvalida('Proveedor desconocido');
  }

  return {
    actual: (id) => guardadas[id] || entorno[id] || '',
    async guardar(id, clave) {
      verificarId(id);
      if (typeof clave !== 'string' || !FORMA_CLAVE.test(clave.trim())) throw entradaInvalida('La clave no tiene un formato válido');
      guardadas = { ...guardadas, [id]: clave.trim() };
      await persistir();
    },
    async quitar(id) {
      verificarId(id);
      const { [id]: _, ...resto } = guardadas;
      guardadas = resto;
      await persistir();
    },
  };
}
