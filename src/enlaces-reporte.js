// Las fichas de «Guardados» dentro del resumen del chat propio. Se añaden al mostrarlo, no al generarlo:
// así los resúmenes ya hechos también las tienen y se completan conforme avanza la cola, sin pagar otra vez.
import { extraerEnlaces } from './enlaces.js';
import { escaparHtml } from './reporte.js';

export function fichasDeReporte(datos, guardados, propios) {
  if (!propios.includes(datos?.chat)) return [];
  const porUrl = new Map(guardados.map((i) => [i.url, i]));
  const urls = new Set((datos.conversacion ?? []).flatMap((m) => extraerEnlaces(m.texto)));
  return [...urls].map((u) => porUrl.get(u)).filter(Boolean);
}

const comandosDe = (f) => [...(f.repos ?? []).map((r) => r.clonar), ...(f.comandos ?? [])];
const sinFicha = { pendiente: 'En espera: todavía no se revisa.', error: 'No se pudo abrir.', 'sin-abrir': 'Sin abrir: ábrelo desde «Guardados».' };

const ESTILO = '<style>.enlaces code{display:block;margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}.enlaces li{overflow-wrap:anywhere}</style>';

export function seccionEnlaces(items) {
  if (items.length === 0) return '';
  const fila = (i) => {
    const f = i.estado === 'listo' ? i.ficha : null;
    const abrir = /^https?:\/\//.test(i.url) ? `<a href="${escaparHtml(i.url)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : '';
    const cuerpo = f
      ? `<p>${escaparHtml(f.queEs)}${f.paraQue ? ` <strong>Para qué:</strong> ${escaparHtml(f.paraQue)}` : ''}</p>${comandosDe(f).map((c) => `<code>${escaparHtml(c)}</code>`).join('')}`
      : `<p>${sinFicha[i.estado] ?? ''}</p>`;
    return `<li><strong>${escaparHtml(f ? f.titulo : i.url)}</strong>${cuerpo}<p class="origen">${abrir}</p></li>`;
  };
  return `${ESTILO}<section class="enlaces"><h2>Lo que había en tus enlaces <span class="cuenta">${items.length}</span></h2>
<ul class="temas">${items.map(fila).join('')}</ul></section>\n`;
}

export function markdownEnlaces(items) {
  return items.flatMap((i) => {
    const f = i.estado === 'listo' ? i.ficha : null;
    if (!f) return [`### ${i.url}`, '', sinFicha[i.estado] ?? '', ''];
    const comandos = comandosDe(f);
    return [`### ${f.titulo}`, '', i.url, '', f.queEs, ...(f.paraQue ? ['', `Para qué: ${f.paraQue}`] : []), ...(comandos.length ? ['', 'Comandos copiados de la fuente (revísalos antes de ejecutarlos):', '```', ...comandos, '```'] : []), ''];
  });
}
