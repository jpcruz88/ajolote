// Estado de la sincronización del historial. WhatsApp manda el historial en lotes (webhook messages.set) y
// Evolution agrega el porcentaje (progress, 0 a 100) de la ronda en curso: cada tipo de historial llega en su
// propia ronda y el porcentaje vuelve a empezar. El estado se guarda en un archivo para sobrevivir a reinicios.
// Solo guarda conteos y textos fijos: nunca contenido de mensajes.
import { readFile, writeFile, rename } from 'node:fs/promises';

const ACTIVO_MS = 3 * 60 * 1000; // sin lotes por 3 min: la ronda terminó o se detuvo
const SESION_MS = 30 * 60 * 1000; // sin lotes por 30 min: el siguiente lote es una sincronización nueva
const VIGENTE_MS = 24 * 60 * 60 * 1000; // pasado un día ya no se muestra

function vistaDe(s, t) {
  const sin = { estado: 'sin-datos', progreso: null, faltanMin: null, guardados: 0, recibidos: 0, hace: 0, error: null };
  if (!s) return sin;
  const base = { ...sin, progreso: s.progreso, guardados: s.guardados, recibidos: s.recibidos, hace: Math.round((t - s.ultimo) / 1000) };
  if (s.error) {
    if (t - s.error.en > VIGENTE_MS) return sin;
    return { ...base, estado: 'fallo', error: s.error.mensaje, hace: Math.round((t - s.error.en) / 1000) };
  }
  const silencio = t - s.ultimo;
  if (silencio < ACTIVO_MS) {
    let faltanMin = null;
    if (s.progreso !== null && s.progreso < 100 && s.rondaP0 !== null && s.progreso > s.rondaP0 && s.ultimo > s.rondaInicio) {
      const puntosPorMin = (s.progreso - s.rondaP0) / ((s.ultimo - s.rondaInicio) / 60000);
      faltanMin = Math.max(1, Math.round((100 - s.progreso) / puntosPorMin));
    }
    return { ...base, estado: 'sincronizando', faltanMin };
  }
  if (s.progreso !== null && s.progreso < 100) return { ...base, estado: 'detenido' };
  if (silencio > VIGENTE_MS) return sin;
  return { ...base, estado: 'terminado' };
}

export function crearSincronizacion({ archivo, ahora = () => new Date() }) {
  let estado = null;
  let cargado = false;
  let cola = Promise.resolve(); // los lotes pueden llegar juntos: se anotan de uno en uno

  async function cargar() {
    if (cargado) return;
    cargado = true;
    try { estado = JSON.parse(await readFile(archivo, 'utf8')); } catch { estado = null; }
  }

  async function guardar() {
    await writeFile(`${archivo}.tmp`, JSON.stringify(estado));
    await rename(`${archivo}.tmp`, archivo);
  }

  const encolar = (tarea) => {
    const resultado = cola.then(async () => { await cargar(); await tarea(); await guardar(); });
    cola = resultado.catch(() => {});
    return resultado;
  };

  return {
    // progreso: porcentaje (0 a 100) que manda Evolution; si no viene, solo se cuentan los mensajes.
    registrarLote({ recibidos, nuevos, progreso }) {
      return encolar(() => {
        const t = ahora().getTime();
        let s = estado;
        if (!s || t - s.ultimo > SESION_MS) s = { desde: t, guardados: 0, recibidos: 0, progreso: null, rondaInicio: t, rondaP0: null };
        let p = Number.isFinite(progreso) ? progreso : null;
        // Los lotes se atienden a la vez y uno anterior puede terminar después del de 100 %: no es otra ronda,
        // porque una ronda nueva empieza por debajo de lo que ya se había visto antes del 100.
        if (s.progreso === 100 && s.anterior != null && p !== null && p >= s.anterior) p = null;
        if (p === 100 && s.progreso !== 100) s.anterior = s.progreso;
        if (p !== null && (s.progreso === null || p < s.progreso)) { s.rondaInicio = t; s.rondaP0 = p; }
        estado = { ...s, ultimo: t, progreso: p ?? s.progreso, guardados: s.guardados + nuevos, recibidos: s.recibidos + recibidos, error: null };
      });
    },
    registrarError(mensaje) {
      return encolar(() => {
        const t = ahora().getTime();
        const s = estado ?? { desde: t, ultimo: t, guardados: 0, recibidos: 0, progreso: null, rondaInicio: t, rondaP0: null };
        estado = { ...s, error: { mensaje, en: t } };
      });
    },
    async leer() {
      await cola;
      await cargar();
      return vistaDe(estado, ahora().getTime());
    },
  };
}
