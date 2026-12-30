// Detecta la sesión zombi: Evolution sigue diciendo 'open' pero perdió la conexión con WhatsApp y no
// llega ningún mensaje (pasó al quedarse sin su base de datos). Marcar la sesión como "no disponible"
// obliga a usar esa conexión: si falla dos veces seguidas, se reinicia Evolution.
// Lo mismo si se queda en 'connecting' dos revisiones seguidas: reconectar tarda poco; más es que se atoró.
export function crearVigilante({ evolution, reiniciar, avisar = () => {}, ahora = Date.now, esperaMs = 60 * 60 * 1000 }) {
  let fallos = 0;
  let ultimoReinicio = -Infinity;
  return async function revisar() {
    const estado = await evolution.estadoConexion().catch(() => null);
    if (estado === 'connecting') {
      fallos += 1;
    } else if (estado !== 'open') {
      fallos = 0;
      return;
    } else {
      try {
        await evolution.marcarNoDisponible();
        fallos = 0;
        return;
      } catch {
        fallos += 1;
      }
    }
    if (fallos < 2 || ahora() - ultimoReinicio < esperaMs) return;
    fallos = 0;
    ultimoReinicio = ahora();
    try {
      await reiniciar();
      console.error('WhatsApp estaba sin conexión: se reinició Evolution');
      avisar('WhatsApp dejó de recibir mensajes y se reinició la conexión. Revisa que estén llegando.');
    } catch {
      console.error('WhatsApp sin conexión y no se pudo reiniciar Evolution');
      avisar('WhatsApp dejó de recibir mensajes y no se pudo reiniciar Evolution.');
    }
  };
}
