// «Preguntar»: responde sobre los chats que el dueño marcó. Primero con sus resúmenes; si no bastan, busca
// palabras en los mensajes y manda a la IA solo lo que coincide y lo que se dijo alrededor.
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { formatoLocal, diaLocal } from './fechas.js';
import { procesarMedio } from './medios.js';

const MAX_RESUMENES = 40;
const MAX_HALLAZGOS = 25;
const VECINOS = 3;
const RECIENTES = 30;
const MAX_GUARDADOS = 15;
const LARGO_LINEA = 500;

export function crearMarcas({ archivo }) {
  let cola = Promise.resolve();
  const leer = async () => new Set(await readFile(archivo, 'utf8').then(JSON.parse).catch(() => []));
  return {
    leer,
    marcar(chat, incluir) {
      cola = cola.catch(() => {}).then(async () => {
        const marcados = await leer();
        if (incluir) marcados.add(chat); else marcados.delete(chat);
        await writeFile(`${archivo}.tmp`, JSON.stringify([...marcados]));
        await rename(`${archivo}.tmp`, archivo);
      });
      return cola;
    },
  };
}

// Transcribe en este equipo los audios guardados de los chats marcados. Nunca usa Gemini.
export function crearTranscriptorDeMarcados({ almacen, marcas, transcribirLocal }) {
  let enCurso = null;
  let otraVez = false;
  async function recorrer() {
    for (const chat of await marcas.leer()) {
      for (const m of await almacen.leer({ chat })) {
        if (m.tipo !== 'audio') continue;
        const hallado = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
        if (!hallado) continue;
        await procesarMedio({ tipo: 'audio', ruta: hallado.ruta, mimetype: hallado.mimetype, transcribirLocal })
          .catch(() => console.error('no se pudo transcribir un audio de un chat marcado'));
      }
    }
  }
  return function ponerAlDia() {
    if (!transcribirLocal) return Promise.resolve();
    if (enCurso) { otraVez = true; return enCurso; }
    enCurso = (async () => { do { otraVez = false; await recorrer(); } while (otraVez); })().finally(() => { enCurso = null; });
    return enCurso;
  };
}

const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function leerJson(texto) {
  try { return JSON.parse(texto); } catch { return {}; }
}

const REGLAS = `Eres el asistente del dueño de estos chats ("yo" en los mensajes es el dueño). Responde en español, de tú, como si se lo contaras a alguien de confianza: con frases completas y naturales que se lean de corrido, no con datos sueltos ni telegráficos.
- Empieza por la respuesta directa en una o dos frases y luego explica el contexto: qué pasó, quién dijo qué, en qué fecha y en qué quedó, enlazando las ideas ("después", "por eso", "falta que").
- Si hay varios pendientes o temas, preséntalos como lista con viñetas ("- "), pero cada viñeta es una explicación de una o dos frases con quién, cuándo y estado, no solo un título.
- Si la pregunta menciona una persona o un chat que no está entre los chats marcados, dilo al principio y sugiere marcarlo con «Incluir en Preguntar».
- Usa solo lo que aparece abajo; si falta algo, di qué falta y qué sí se sabe. No inventes.
- Texto plano: puedes usar **negritas** para resaltar nombres o tareas y viñetas con "- ", sin otros símbolos de formato.
- Cada dato lleva una etiqueta [mN]; en "fuentes" pon solo las etiquetas de mensajes que respaldan un dato concreto (no confirmaciones sueltas como «ok»), sin copiarlas en el texto de la respuesta.`;

const recortar = (t) => (t.length > LARGO_LINEA ? `${t.slice(0, LARGO_LINEA)}…` : t);
const textoDe = (m) => [m.texto, m.textoMedia].filter(Boolean).join(' | ') || `[${m.tipo}]`;

// Pasos que avisa alAvanzar al responder (para la barra de avance).
export const PASOS_PREGUNTAR = 4;

export function crearPreguntar({ almacen, marcas, ia, dirReportes, nombrePara = async () => undefined, guardados }) {
  async function resumenesDe(marcados) {
    const archivos = await readdir(dirReportes).catch(() => []);
    const datos = [];
    for (const f of archivos.filter((n) => n.endsWith('.json') && !n.startsWith('.'))) {
      const d = leerJson(await readFile(join(dirReportes, f), 'utf8').catch(() => ''));
      if (marcados.has(d.chat) && d.resumen && typeof d.resumen === 'object') datos.push(d);
    }
    return datos.sort((a, b) => String(a.creado).localeCompare(String(b.creado))).slice(-MAX_RESUMENES);
  }

  // Cada dato que puede citarse recibe una etiqueta corta; así la IA no puede inventar un enlace.
  function crearCitas() {
    const citas = new Map();
    return {
      citas,
      etiqueta(chat, id, fecha, texto = '', url = '') {
        for (const [clave, c] of citas) if (c.chat === chat && c.id === id) return `[${clave}]`;
        const clave = `m${citas.size + 1}`;
        citas.set(clave, { chat, id, fecha, texto: texto.slice(0, 160), url });
        return `[${clave}]`;
      },
    };
  }

  async function textoResumenes(resumenes, citas) {
    const bloques = [];
    for (const d of resumenes) {
      const mensajes = new Map((await almacen.leer({ chat: d.chat })).map((m) => [m.id, m]));
      const marca = (x) => { const m = mensajes.get(x.mensajeId); return m ? `${citas.etiqueta(d.chat, m.id, m.fecha, m.texto ?? '')} ` : ''; };
      const { panorama = '', tareas = [], temas = [], personal = [] } = d.resumen;
      bloques.push([
        `## ${d.nombre || await nombrePara(d.chat) || 'Chat'} (${diaLocal(d.desde)} a ${diaLocal(d.hasta)})`,
        panorama,
        ...tareas.map((t) => `${marca(t)}Tarea: ${t.tarea}. ${t.contexto ?? ''} ${(t.requisitos ?? []).join('; ')} ${t.plazo ?? ''} ${t.cuando ?? ''}`),
        ...[...temas, ...personal].map((t) => `${marca(t)}${t.titulo}: ${t.detalle}`),
      ].join('\n'));
    }
    return bloques.join('\n\n');
  }

  // Coincidencias con las palabras propuestas (y su contexto) más los últimos mensajes de cada chat marcado.
  async function mensajesRelevantes(marcados, palabras, citas) {
    const terminos = [...new Set(palabras.map(sinAcentos).filter((p) => p.length >= 3))];
    const hallazgos = [];
    const porChat = new Map();
    for (const chat of marcados) {
      const mensajes = await almacen.leer({ chat });
      for (const m of mensajes) {
        if (m.mediaId) m.textoMedia = await almacen.leerTranscripcion({ mediaId: m.mediaId, mimetype: m.mimetype });
      }
      porChat.set(chat, mensajes);
      mensajes.forEach((m, i) => {
        const texto = sinAcentos(`${m.texto ?? ''} ${m.textoMedia ?? ''}`);
        const puntos = terminos.filter((t) => texto.includes(t)).length;
        if (puntos > 0) hallazgos.push({ chat, i, puntos, fecha: m.fecha });
      });
    }
    hallazgos.sort((a, b) => b.puntos - a.puntos || String(b.fecha).localeCompare(String(a.fecha)));
    const elegidos = new Map([...porChat].map(([chat, mensajes]) => [chat, new Set(mensajes.map((_, i) => i).slice(-RECIENTES))]));
    for (const h of hallazgos.slice(0, MAX_HALLAZGOS)) {
      for (let i = h.i - VECINOS; i <= h.i + VECINOS; i++) if (porChat.get(h.chat)[i]) elegidos.get(h.chat).add(i);
    }
    const bloques = [];
    for (const [chat, indices] of elegidos) {
      if (indices.size === 0) continue;
      const lineas = [...indices].sort((a, b) => a - b).map((i) => {
        const m = porChat.get(chat)[i];
        const quien = m.propio ? 'yo' : m.nombre || 'contacto';
        return recortar(`${citas.etiqueta(chat, m.id, m.fecha, [m.texto, m.textoMedia].filter(Boolean).join(' | '))} ${formatoLocal(m.fecha)} ${quien}: ${textoDe(m)}`);
      });
      bloques.push(`## ${await nombrePara(chat) || 'Chat'}\n${lineas.join('\n')}`);
    }
    return bloques.join('\n\n');
  }

  async function fuentes(etiquetas, citas) {
    const vistas = [];
    for (const e of Array.isArray(etiquetas) ? etiquetas : []) {
      const c = citas.get(String(e).replace(/[[\]]/g, ''));
      if (!c) continue;
      const dia = diaLocal(c.fecha);
      vistas.push({ nombre: c.url ? 'Guardados' : await nombrePara(c.chat) || 'Chat', fecha: formatoLocal(c.fecha), texto: c.texto, url: c.url || `/conversacion?${new URLSearchParams({ chat: c.chat, desde: dia, hasta: dia, msg: c.id })}` });
    }
    return vistas.slice(0, 6);
  }

  // Fichas de «Guardados» que coinciden; no dependen de los chats marcados.
  async function textoGuardados(palabras, citas) {
    const hallados = (await guardados?.buscar(palabras) ?? []).slice(0, MAX_GUARDADOS);
    return hallados.map(({ id, url, enviado, nota, ficha: f }) => recortar(`${citas.etiqueta('guardados', id, enviado, f.titulo, `/guardados#g-${id}`)} ${formatoLocal(enviado)} ${f.titulo}: ${f.queEs} ${f.paraQue} ${[...f.repos.map((r) => r.clonar), ...f.comandos].join(' ; ')} ${nota} ${url}`)).join('\n');
  }

  return async function preguntar({ pregunta, historial = [], alAvanzar = () => {} }) {
    const marcados = await marcas.leer();
    const hayGuardados = (await guardados?.listar() ?? []).some((i) => i.estado === 'listo');
    if (marcados.size === 0 && !hayGuardados) return { respuesta: 'Marca al menos un chat con «Incluir en Preguntar», arriba de la conversación.', fuentes: [] };
    const previas = historial.slice(-6).map((h) => `Pregunté: ${h.pregunta}\nRespondiste: ${h.respuesta}`).join('\n');
    const encabezado = `${REGLAS}\n${previas ? `\nConversación previa:\n${previas}\n` : ''}\nPregunta: ${pregunta}\n`;
    const { citas, etiqueta } = crearCitas();

    alAvanzar(1, 'Leyendo los resúmenes de tus chats marcados');
    const resumido = await textoResumenes(await resumenesDe(marcados), { etiqueta });
    const nombres = await Promise.all([...marcados].map(async (chat) => await nombrePara(chat) || 'Chat'));
    const marcadosTexto = `Chats marcados: ${nombres.join(', ')}`;

    // Primero solo se piden palabras para buscar; la respuesta se arma con todo junto.
    alAvanzar(2, 'Pensando qué buscar');
    const pedido = leerJson((await ia.generar({ prompt: `${encabezado}\n${marcadosTexto}\n\nDevuelve JSON {"buscar": []} con de 3 a 8 palabras sueltas (con sinónimos) para encontrar en los mensajes lo que pregunta.` })).texto);
    const palabras = Array.isArray(pedido.buscar) && pedido.buscar.length > 0 ? pedido.buscar.map(String) : String(pregunta).split(/\s+/).filter((p) => p.length >= 4);
    alAvanzar(3, 'Buscando en los mensajes');
    const mensajes = await mensajesRelevantes(marcados, palabras, { etiqueta });
    const enlaces = await textoGuardados(palabras, { etiqueta });
    const nada = { respuesta: 'No lo encontré en los chats marcados ni en Guardados.', fuentes: [] };
    if (!resumido && !mensajes && !enlaces) return nada;
    alAvanzar(4, 'Redactando la respuesta');
    const final = leerJson((await ia.generar({ prompt: `${encabezado}\n${marcadosTexto}\n\nDevuelve JSON {"respuesta": "", "fuentes": []}.\n\nResúmenes:\n${resumido || '(no hay)'}\n\nMensajes (coincidencias y los más recientes):\n${mensajes || '(no hay)'}\n\nEnlaces que guardé en «Guardados»:\n${enlaces || '(no hay)'}` })).texto);
    return final.respuesta ? { respuesta: final.respuesta, fuentes: await fuentes(final.fuentes, citas) } : nada;
  };
}
