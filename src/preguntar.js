// «Preguntar»: responde sobre los chats que el dueño marcó. Primero con sus resúmenes; si no bastan, busca
// palabras en los mensajes y manda a la IA solo lo que coincide y lo que se dijo alrededor.
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { formatoLocal, diaLocal } from './fechas.js';
import { procesarMedio } from './medios.js';

const MAX_RESUMENES = 40;
const MAX_HALLAZGOS = 25;
const VECINOS = 3;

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

const REGLAS = `Responde en español, breve y directo, hablándole de tú al dueño de los chats ("yo" en los mensajes es el dueño). Usa solo lo que aparece abajo: no inventes. Cada dato lleva una etiqueta [mN]; en "fuentes" pon las etiquetas en que te basas.`;

export function crearPreguntar({ almacen, marcas, ia, dirReportes, nombrePara = async () => undefined }) {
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
      etiqueta(chat, id, fecha) {
        const clave = `m${citas.size + 1}`;
        citas.set(clave, { chat, id, fecha });
        return `[${clave}]`;
      },
    };
  }

  async function textoResumenes(resumenes, citas) {
    const bloques = [];
    for (const d of resumenes) {
      const mensajes = new Map((await almacen.leer({ chat: d.chat })).map((m) => [m.id, m]));
      const marca = (x) => { const m = mensajes.get(x.mensajeId); return m ? `${citas.etiqueta(d.chat, m.id, m.fecha)} ` : ''; };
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

  async function buscar(marcados, palabras, citas) {
    const terminos = [...new Set(palabras.map(sinAcentos).filter((p) => p.length >= 3))];
    if (terminos.length === 0) return '';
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
    const elegidos = new Map();
    for (const h of hallazgos.slice(0, MAX_HALLAZGOS)) {
      const indices = elegidos.get(h.chat) ?? new Set();
      for (let i = h.i - VECINOS; i <= h.i + VECINOS; i++) if (porChat.get(h.chat)[i]) indices.add(i);
      elegidos.set(h.chat, indices);
    }
    const bloques = [];
    for (const [chat, indices] of elegidos) {
      const lineas = [...indices].sort((a, b) => a - b).map((i) => {
        const m = porChat.get(chat)[i];
        const quien = m.propio ? 'yo' : m.nombre || 'contacto';
        return `${citas.etiqueta(chat, m.id, m.fecha)} ${formatoLocal(m.fecha)} ${quien}: ${[m.texto, m.textoMedia].filter(Boolean).join(' | ') || `[${m.tipo}]`}`;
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
      vistas.push({ nombre: await nombrePara(c.chat) || 'Chat', fecha: formatoLocal(c.fecha), url: `/conversacion?${new URLSearchParams({ chat: c.chat, desde: dia, hasta: dia, msg: c.id })}` });
    }
    return vistas.slice(0, 6);
  }

  return async function preguntar({ pregunta, historial = [] }) {
    const marcados = await marcas.leer();
    if (marcados.size === 0) return { respuesta: 'Marca al menos un chat con «Incluir en Preguntar», arriba de la conversación.', fuentes: [] };
    const previas = historial.slice(-6).map((h) => `Pregunté: ${h.pregunta}\nRespondiste: ${h.respuesta}`).join('\n');
    const encabezado = `${REGLAS}\n${previas ? `\nConversación previa:\n${previas}\n` : ''}\nPregunta: ${pregunta}\n`;
    const { citas, etiqueta } = crearCitas();

    const resumido = await textoResumenes(await resumenesDe(marcados), { etiqueta });
    const primero = leerJson((await ia.generar({ prompt: `${encabezado}\nDevuelve JSON {"suficiente": true o false, "respuesta": "", "fuentes": [], "buscar": []}. Si los resúmenes no contestan con seguridad, pon "suficiente": false y en "buscar" de 3 a 8 palabras sueltas (con sinónimos) para encontrarlo en los mensajes.\n\nResúmenes:\n${resumido || '(no hay)'}` })).texto);
    if (primero.suficiente === true && primero.respuesta) return { respuesta: primero.respuesta, fuentes: await fuentes(primero.fuentes, citas) };

    const palabras = Array.isArray(primero.buscar) && primero.buscar.length > 0 ? primero.buscar.map(String) : String(pregunta).split(/\s+/).filter((p) => p.length >= 4);
    const hallado = await buscar(marcados, palabras, { etiqueta });
    const nada = { respuesta: 'No lo encontré en los chats marcados.', fuentes: [] };
    if (!hallado) return nada;
    const segundo = leerJson((await ia.generar({ prompt: `${encabezado}\nDevuelve JSON {"respuesta": "", "fuentes": []}. Si no está, dilo.\n\nMensajes encontrados:\n${hallado}` })).texto);
    return segundo.respuesta ? { respuesta: segundo.respuesta, fuentes: await fuentes(segundo.fuentes, citas) } : nada;
  };
}
