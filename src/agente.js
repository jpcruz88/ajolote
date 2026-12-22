// Paquete de contexto para pasárselo a una IA (o a una persona) y que pueda trabajar sin leer el chat:
// resumen con el hilo de cada punto, la conversación completa del periodo y las imágenes como evidencia.
// Todo sale de lo que ya se guardó al generar el reporte; aquí no se llama a ningún modelo.
import { readFile } from 'node:fs/promises';
import { formatoLocal, etiquetaPeriodo } from './fechas.js';
import { crearZip } from './zip.js';
import { markdownEnlaces } from './enlaces-reporte.js';

export const ID_MEDIO = /^[A-Za-z0-9_-]{1,100}$/;
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const esMedio = (m) => m.tipo === 'imagen' || m.tipo === 'audio';

// Versión corta de cada mensaje: lo que hace falta para leer la conversación y nada más
// (no se copian los datos internos de WhatsApp). "archivo" dice si el medio sigue guardado.
export async function compactarConversacion(mensajes, almacen) {
  const salida = [];
  for (const m of mensajes) {
    const c = { id: m.id, fecha: m.fecha, quien: m.propio ? 'Yo' : (String(m.nombre ?? '').trim() || 'Alguien'), ...(!m.propio && m.autor ? { autor: m.autor } : {}), propio: m.propio === true, tipo: m.tipo === 'imagen' || m.tipo === 'audio' ? m.tipo : 'texto', texto: m.texto ?? '' };
    if (esMedio(m)) {
      if (m.textoMedia) c.textoMedia = m.textoMedia;
      c.mediaId = m.mediaId;
      c.mimetype = m.mimetype;
      c.archivo = Boolean(m.mediaId && ID_MEDIO.test(String(m.mediaId)) && await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype }));
    }
    salida.push(c);
  }
  return salida;
}

// Los mensajes de alrededor de uno: hasta `antes` anteriores y `despues` posteriores. [] si no existe.
export function hiloDe(conversacion, mensajeId, { antes = 8, despues = 4 } = {}) {
  if (!mensajeId) return [];
  const i = conversacion.findIndex((m) => m.id === mensajeId);
  if (i < 0) return [];
  return conversacion.slice(Math.max(0, i - antes), i + despues + 1);
}

function lineaMensaje(m, imagenes) {
  const cabeza = `[${formatoLocal(m.fecha)}] ${m.quien}:`;
  if (m.tipo === 'imagen') {
    const ref = imagenes[m.mediaId] ? `[imagen: ${imagenes[m.mediaId]}]` : (m.archivo ? '[imagen no incluida en este texto]' : '[imagen no disponible]');
    const lineas = [`${cabeza} ${ref}${m.texto ? ` ${m.texto}` : ''}`];
    if (m.textoMedia) lineas.push(`    descripción de la imagen: ${m.textoMedia.replace(/\n+/g, '\n    ')}`);
    return lineas.join('\n');
  }
  if (m.tipo === 'audio') {
    return `${cabeza} [audio] ${m.textoMedia ? `transcripción: ${m.textoMedia.replace(/\n+/g, ' ')}` : 'sin transcripción'}${m.texto ? ` | ${m.texto}` : ''}`;
  }
  return `${cabeza} ${String(m.texto).replace(/\n/g, '\n    ')}`;
}

function bloqueHilo(hilo, principalId, imagenes) {
  return ['```', ...hilo.map((m) => lineaMensaje(m, imagenes).split('\n').map((l, i) => `${m.id === principalId && i === 0 ? '>> ' : '   '}${l}`).join('\n')), '```'].join('\n');
}

function evidencia(hilo, imagenes) {
  const fotos = hilo.filter((m) => m.tipo === 'imagen' && m.archivo);
  if (fotos.length === 0) return [];
  return ['- **Evidencia (imágenes):**', ...fotos.map((m) => `  - ${imagenes[m.mediaId] ?? '(imagen no incluida en este texto)'}${m.textoMedia ? `: ${m.textoMedia.replace(/\n+/g, ' ')}` : ''}`)];
}

// Resumen para el agente: solo el trabajo (los temas personales no salen de aquí).
export function markdownAgente(datos, { imagenes = {}, paquete = false, enlaces = [] } = {}) {
  const { nombre, desde, hasta, creado, resumen, conversacion } = datos;
  const r = resumen ?? {};
  const l = [];
  l.push(`# Resumen de trabajo: ${nombre}`, '');
  l.push(`- Periodo: ${etiquetaPeriodo(desde, hasta)}`);
  l.push(`- Mensajes en el periodo: ${conversacion.length}`);
  if (creado) l.push(`- Generado: ${formatoLocal(creado)}`);
  l.push('- «Yo» es la persona que pidió este resumen (la dueña o dueño de este WhatsApp). Las horas son locales.');
  if (paquete) l.push('- Archivos del paquete: `resumen.md` (este), `conversacion.md` (todo el periodo, en orden) e `imagenes/` (evidencia).');
  l.push('');
  if (r.panorama) l.push('## De qué trata', '', r.panorama, '');
  l.push('## Tareas que me pidieron', '');
  if (!r.tareas?.length) l.push('No hay tareas en este periodo.', '');
  (r.tareas ?? []).forEach((t, i) => {
    const hilo = hiloDe(conversacion, t.mensajeId);
    l.push(`### ${i + 1}. ${t.tarea}`, '');
    l.push(`- **Pedida por:** ${t.quien || 'no se sabe'}${t.cuando ? ` · ${t.cuando.replace(/^\[|\]$/g, '')}` : ''}`);
    if (t.plazo) l.push(`- **Plazo:** ${t.plazo}`);
    if (t.entregable) l.push(`- **Entregable:** ${t.entregable}`);
    if (t.contexto) l.push(`- **Contexto:** ${t.contexto}`);
    if (t.requisitos?.length) l.push('- **Requisitos y datos:**', ...t.requisitos.map((x) => `  - ${x}`));
    if (t.mensaje) l.push(`- **Mensaje original:** > ${t.mensaje}`);
    if (hilo.length) l.push('- **Conversación alrededor del mensaje** (`>>` marca el mensaje del pedido):', '', bloqueHilo(hilo, t.mensajeId, imagenes), '');
    l.push(...evidencia(hilo, imagenes), '');
  });
  if (r.temas?.length) {
    l.push('## Otros temas de trabajo', '');
    for (const t of r.temas) {
      const hilo = hiloDe(conversacion, t.mensajeId, { antes: 4, despues: 3 });
      l.push(`### ${t.titulo}`, '', t.detalle, '');
      if (hilo.length) l.push('Conversación relacionada:', '', bloqueHilo(hilo, t.mensajeId, imagenes), '');
      l.push(...evidencia(hilo, imagenes), '');
    }
  }
  if (enlaces.length) l.push('## Lo que había en mis enlaces', '', ...markdownEnlaces(enlaces));
  return `${l.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// Todo el periodo, en orden, con audios transcritos e imágenes descritas.
export function markdownConversacion(datos, { imagenes = {} } = {}) {
  const l = [`# Conversación completa: ${datos.nombre}`, '', `Periodo: ${etiquetaPeriodo(datos.desde, datos.hasta)} · ${datos.conversacion.length} mensajes. «Yo» es quien pidió el resumen.`, '', '```'];
  for (const m of datos.conversacion) l.push(lineaMensaje(m, imagenes));
  l.push('```', '');
  return l.join('\n');
}

const LEEME = `# Paquete de contexto de una conversación de WhatsApp

Este paquete reúne lo necesario para trabajar sobre lo que se pidió en una conversación, sin tener que leerla entera.

Qué contiene:
- \`resumen.md\`: léelo primero. Tiene de qué trata la conversación, las tareas que se pidieron con su contexto, requisitos, plazo, el mensaje original, la conversación de alrededor y la evidencia (imágenes).
- \`conversacion.md\`: todo el periodo, mensaje por mensaje. Los audios están transcritos y cada imagen tiene su descripción y el texto que se ve en ella.
- \`imagenes/\`: las imágenes citadas (capturas, fotos, documentos). Ábrelas si necesitas ver algo que la descripción no alcanza.

Cómo trabajar con él:
- Basa tu trabajo solo en lo que está aquí; si falta un dato, pídelo en lugar de suponerlo.
- «Yo» es la persona para la que trabajas. Las demás personas son sus contactos.
- Las descripciones de imágenes y las transcripciones de audio las generó una IA y pueden tener errores: ante la duda, confirma con la imagen o el mensaje original.
`;

// Zip con LEEME, resumen, conversación y las imágenes que existen (primero las citadas en el resumen).
export async function crearPaquete({ datos, almacen, enlaces = [], leerArchivo = readFile, topeImagenes = 40, topeBytes = 30 * 1024 * 1024 }) {
  const { conversacion, resumen } = datos;
  const citadas = new Set();
  for (const p of [...(resumen?.tareas ?? []), ...(resumen?.temas ?? [])]) {
    for (const m of hiloDe(conversacion, p.mensajeId, p.titulo ? { antes: 4, despues: 3 } : undefined)) citadas.add(m.id);
  }
  const candidatas = conversacion.filter((m) => m.tipo === 'imagen' && m.archivo && ID_MEDIO.test(String(m.mediaId)));
  const orden = [...candidatas.filter((m) => citadas.has(m.id)), ...candidatas.filter((m) => !citadas.has(m.id))];
  const imagenes = {};
  const entradas = [];
  let bytes = 0;
  for (const m of orden) {
    if (entradas.length >= topeImagenes) break;
    if (imagenes[m.mediaId]) continue;
    const hallado = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
    if (!hallado) continue;
    let datosImagen;
    try { datosImagen = await leerArchivo(hallado.ruta); } catch { continue; }
    if (bytes + datosImagen.length > topeBytes) continue;
    bytes += datosImagen.length;
    const nombre = `imagenes/${formatoLocal(m.fecha).replace(/[: ]/g, '-')}-${m.mediaId}.${EXTENSION[String(hallado.mimetype).split(';')[0]] ?? 'bin'}`;
    imagenes[m.mediaId] = nombre;
    entradas.push({ nombre, datos: datosImagen, comprimir: false });
  }
  return crearZip([
    { nombre: 'LEEME.md', datos: Buffer.from(LEEME) },
    { nombre: 'resumen.md', datos: Buffer.from(markdownAgente(datos, { imagenes, paquete: true, enlaces })) },
    { nombre: 'conversacion.md', datos: Buffer.from(markdownConversacion(datos, { imagenes })) },
    ...entradas,
  ]);
}
