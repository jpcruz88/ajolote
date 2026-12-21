// Arma el prompt y pide a la IA para separar trabajo y personal.
import { formatoLocal } from './fechas.js';
import { crearIA } from './ia.js';

const INSTRUCCIONES = `Eres un asistente que resume conversaciones de WhatsApp para su dueño.
"yo" es el dueño; los demás son sus contactos.
Responde en español, solo con JSON con un texto y tres listas. Escribe para alguien que no leyó la conversación: nombra a las personas, los proyectos, tickets, lugares y montos que se mencionan, sin darlos por sabidos. Los textos se le leen al dueño: háblale de tú y nunca lo llames «el usuario».
- "panorama": de dos a tres frases que expliquen de qué trató la conversación en este periodo: quiénes hablaron, el asunto principal y cómo quedó (qué se acordó o qué sigue pendiente).
- "tareas": lo que me pidieron hacer; lista vacía si no hay. Cada una con:
  "tarea" (qué hay que hacer, en una frase corta que empiece con verbo y se entienda sin leer la conversación: incluye el objeto concreto y para quién o para qué),
  "contexto" (de tres a cinco frases con todo lo necesario para hacerla sin leer la conversación: por qué se pidió, de qué proyecto, cliente o ticket es, qué se había hecho o acordado antes y qué depende de ella; vacío solo si de verdad no hay nada más),
  "requisitos" (lista de los datos concretos que se dieron para hacerla: cifras, nombres, enlaces, rutas o nombres de archivo, formatos, pasos, condiciones y cualquier texto que se vea en una imagen; cada uno copiado o resumido con exactitud; lista vacía si no hay),
  "plazo" (la fecha límite o urgencia, tal como se dijo, por ejemplo "el viernes" o "hoy antes de las 5"; vacío si no se dijo),
  "entregable" (qué se debe entregar y a quién; vacío si no se dijo),
  "mensaje" (el mensaje donde me lo pidieron, copiado tal cual de la conversación, sin corregirlo y de 200 caracteres como máximo; si es más largo copia solo la parte que lo pide),
  "quien" (el nombre de quien la pidió) y
  "cuando" (cuándo me la pidieron: la fecha y hora del mensaje donde se pidió, citada tal cual en la forma [AAAA-MM-DD HH:MM]; no es una fecha límite).
- "temas": SOLO asuntos de trabajo (proyectos, clientes, tickets, entregas, reuniones de trabajo, dinero del negocio). Cada uno con "titulo" (de 2 a 5 palabras), "detalle" (de tres a cinco frases: qué pasó, quién dijo o decidió qué, con qué cifras, nombres o enlaces, y cómo quedó) y "cuando" (la fecha y hora del primer mensaje donde se habló del tema, en la forma [AAAA-MM-DD HH:MM]).
- "personal": todo lo que no sea trabajo (amigos, familia, pareja, bromas, planes, salud, gustos). Cada uno con "titulo", "detalle" (igual de concreto) y "cuando" (igual que en los temas); sin detalles sensibles innecesarios.
Si un tema es ambiguo, ponlo en "personal". No uses signos de interrogación para marcar dudas: si algo no queda claro, dilo con palabras. Si no hay asuntos de trabajo, "temas" es una lista vacía.
No inventes nada que no esté en los mensajes.`;

const ESQUEMA = (() => {
  const cadena = { type: 'STRING' };
  const listaTexto = { type: 'ARRAY', items: { type: 'STRING' } };
  const lista = (propiedades) => ({
    type: 'ARRAY',
    items: { type: 'OBJECT', properties: propiedades, required: Object.keys(propiedades) },
  });
  return {
    type: 'OBJECT',
    properties: {
      panorama: cadena,
      tareas: lista({ tarea: cadena, contexto: cadena, requisitos: listaTexto, plazo: cadena, entregable: cadena, mensaje: cadena, quien: cadena, cuando: cadena }),
      temas: lista({ titulo: cadena, detalle: cadena, cuando: cadena }),
      personal: lista({ titulo: cadena, detalle: cadena, cuando: cadena }),
    },
    required: ['panorama', 'tareas', 'temas', 'personal'],
  };
})();

const normalizar = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/^["“”«»' ]+|["“”«»' ]+$/g, '').trim();
const limpio = (v) => (typeof v === 'string' ? v.trim() : '');
// El modelo a veces marca dudas con «(?)»: no sirve de nada al lector. Las citas copiadas no se tocan.
const sinDuda = (v) => limpio(typeof v === 'string' ? v.replace(/\s*\(\?\)/g, '') : v);

// El JSON de Gemini, ya limpio; null si no tiene la forma pedida.
function leerEstructura(texto, mensajes = []) {
  let d;
  try { d = JSON.parse(texto); } catch { return null; }
  if (!d || !Array.isArray(d.tareas) || !Array.isArray(d.temas) || !Array.isArray(d.personal)) return null;
  // La cita solo se conserva si de verdad aparece en la conversación: así no se muestra algo que Gemini inventó.
  const filas = mensajes.map((m) => ({ id: m.id, ajeno: m.propio !== true, texto: normalizar(textoDe(m)), minuto: formatoLocal(m.fecha) }));
  const sinPuntos = (cita) => normalizar(cita.replace(/(\.{3}|…)\s*$/, ''));
  const citaReal = (cita) => { const q = sinPuntos(cita); return q && filas.some((f) => f.texto.includes(q)) ? cita : ''; };
  // El mensaje al que enlaza cada punto: el de la cita si hay; si no, el de esa hora ("[AAAA-MM-DD HH:MM]").
  // Con varios a la misma hora, en las tareas se prefiere el ajeno (quien la pidió).
  const ubicar = ({ cita, cuando, preferirAjeno }) => {
    const elegir = (lista) => (preferirAjeno ? lista.find((f) => f.ajeno) : undefined) ?? lista[0];
    const q = cita ? sinPuntos(cita) : '';
    const porCita = q ? filas.filter((f) => f.texto.includes(q)) : [];
    if (porCita.length > 0) return elegir(porCita)?.id ?? '';
    const minuto = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(cuando ?? '')?.[1];
    const porHora = minuto ? filas.filter((f) => f.minuto === minuto) : [];
    return elegir(porHora)?.id ?? '';
  };
  const tarea = (x) => {
    const mensaje = citaReal(limpio(x?.mensaje));
    const requisitos = Array.isArray(x?.requisitos) ? x.requisitos.map(limpio).filter(Boolean) : [];
    return { tarea: sinDuda(x?.tarea), contexto: sinDuda(x?.contexto), requisitos, plazo: limpio(x?.plazo), entregable: limpio(x?.entregable), mensaje, mensajeId: ubicar({ cita: mensaje, cuando: x?.cuando, preferirAjeno: true }), quien: limpio(x?.quien), cuando: limpio(x?.cuando) };
  };
  const tema = (x) => ({ titulo: sinDuda(x?.titulo), detalle: sinDuda(x?.detalle), cuando: limpio(x?.cuando), mensajeId: ubicar({ cuando: x?.cuando }) });
  return {
    panorama: sinDuda(d.panorama),
    tareas: d.tareas.map(tarea).filter((x) => x.tarea),
    temas: d.temas.map(tema).filter((x) => x.titulo || x.detalle),
    personal: d.personal.map(tema).filter((x) => x.titulo || x.detalle),
  };
}

// Se agrega solo cuando la conversación es de un grupo: ahí escriben varias personas.
const NOTA_GRUPO = `

Esta conversación es de un grupo: escriben varias personas y cada línea empieza con el nombre de quien escribió.
En las tareas indica quién las pidió y no le atribuyas a una persona lo que dijo otra.
Si una tarea es para otra persona y no para mí, no la pongas en las tareas; menciónala en los temas.`;

// Texto visible de un mensaje: audio e imagen usan su textoMedia
// (transcripción o descripción); si no hay nada, se marca como no procesado.
function textoDe(m) {
  if ((m.tipo === 'audio' || m.tipo === 'imagen') && m.sinMedio && !m.textoMedia) {
    // Historial de WhatsApp: el archivo ya no se puede pedir, solo se conserva el texto.
    return [m.texto, `[${m.tipo === 'audio' ? 'audio' : 'imagen'} del historial: no disponible]`].filter(Boolean).join(' | ');
  }
  if (m.tipo === 'audio' || m.tipo === 'imagen') {
    const partes = [m.texto, m.textoMedia].filter(Boolean);
    if (partes.length > 0) return partes.join(' | ');
    return m.tipo === 'audio' ? '[audio no procesado]' : '[imagen no procesada]';
  }
  return m.texto ?? '';
}

function quienEs(m, grupo, contacto) {
  if (m.propio) return 'yo';
  // Un nombre que es solo un emoji o símbolo (por ejemplo ✨) no dice quién es: el resumen no debe repetirlo.
  const conLetras = (n) => /[\p{L}\p{N}]/u.test(n);
  if (!grupo) return conLetras(contacto ?? '') ? contacto : 'contacto';
  const nombre = String(m.nombre ?? '').trim();
  if (!nombre) return 'alguien del grupo';
  return conLetras(nombre) ? nombre : 'alguien sin nombre';
}

// contacto: nombre de la otra persona en un chat individual; sin él se escribe "contacto".
export function construirPrompt(mensajes, { contacto } = {}) {
  const grupo = mensajes.some((m) => m.esGrupo);
  const nombre = String(contacto ?? '').trim();
  const lineas = mensajes.map((m) => `[${formatoLocal(m.fecha)}] ${quienEs(m, grupo, nombre)}: ${textoDe(m)}`);
  return `${INSTRUCCIONES}${grupo ? NOTA_GRUPO : ''}\n\nConversación:\n${lineas.join('\n')}`;
}

// `ia` elige el proveedor (ver ia.js); sin ella se usa solo Gemini con la clave dada.
export async function resumir({
  mensajes,
  apiKey,
  model = 'gemini-3.1-flash-lite',
  fetchFn = fetch,
  contacto,
  ia = crearIA({ proveedores: { gemini: { apiKey, model } }, fetchFn }),
  alResponder,
}) {
  if (!mensajes || mensajes.length === 0) {
    return 'No hay mensajes en ese periodo.';
  }
  const { texto, proveedor, saltados } = await ia.generar({ prompt: construirPrompt(mensajes, { contacto }), esquema: ESQUEMA });
  alResponder?.({ proveedor, saltados });
  // Con la forma pedida: { tareas, temas, personal }. Si no, el texto tal cual (se muestra como Markdown).
  return leerEstructura(texto, mensajes) ?? texto;
}
