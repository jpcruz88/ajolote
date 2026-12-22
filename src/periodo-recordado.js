// El periodo que se deja puesto al entrar a un chat: el de su último resumen. Se deduce de lo ya generado,
// así vale igual en el teléfono y en la computadora.
import { diaLocal } from './fechas.js';

const restar = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

export function periodoRecordado(ultimo, ahora) {
  if (!ultimo) return null;
  const [desde, hasta, creado] = [ultimo.desde, ultimo.hasta, ultimo.creado].map(diaLocal);
  const hoy = diaLocal(ahora.toISOString());
  if (desde === hasta && hasta === creado) return { periodo: 'hoy', desde: hoy, hasta: hoy };
  if (desde === hasta && desde === restar(creado, 1)) return { periodo: 'ayer', desde: restar(hoy, 1), hasta: restar(hoy, 1) };
  if (hasta !== creado) return { periodo: 'rango', desde, hasta };
  // Llegaba hasta el día en que se pidió: ahora llega hasta hoy.
  if (desde === restar(creado, 6)) return { periodo: '7dias', desde: restar(hoy, 6), hasta: hoy };
  return { periodo: 'rango', desde, hasta: hoy };
}
