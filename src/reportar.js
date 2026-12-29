// Orquesta un reporte: valida chat, procesa medios, resume, renderiza y guarda.
import { procesarMedio } from './medios.js';
import { resumir } from './resumen.js';
import { nombreProveedor } from './ia.js';
import { conNombres } from './nombres.js';
import { renderReporte, guardarReporte, guardarDatosReporte, nuevoIdReporte, buscarReporte, registrarReporte } from './reporte.js';
import { compactarConversacion } from './agente.js';
import pkg from '../package.json' with { type: 'json' };

// `evolution` es opcional: si falta el archivo de un medio, se intenta bajarlo una vez.
// Audios e imágenes del historial que se cargan solos al resumir, y el tiempo máximo para hacerlo: el panel llega
// por un túnel que corta las peticiones largas, y WhatsApp se pide de uno en uno con pausa.
const TOPE_RECUPERAR = 30;
const PRESUPUESTO_MS = 45_000;
const SIMULTANEOS = 4; // transcripciones a la vez
const esMedio = (m) => m.tipo === 'audio' || m.tipo === 'imagen';

// Pide a WhatsApp los archivos del historial que faltan, los más recientes primero. Los que no se logran
// quedan sin archivo y el resumen los marca como no disponibles.
async function cargarDelHistorial({ chat, mensajes, almacen, recuperar, tope, presupuestoMs, avanza = () => {} }) {
  const faltan = [];
  for (const m of mensajes) {
    if (esMedio(m) && m.sinMedio && m.medio && !(await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype }))) faltan.push(m);
  }
  const inicio = Date.now();
  const total = Math.min(faltan.length, tope);
  let intentos = 0;
  for (const m of faltan.reverse()) {
    if (intentos >= tope || Date.now() - inicio >= presupuestoMs) break;
    avanza('cargando', { hecho: intentos, total });
    intentos++;
    try { await recuperar({ cuerpo: { chat, id: m.id } }); } catch { /* sigue sin archivo */ }
  }
}

// Cuántos audios e imágenes del historial siguen sin archivo tras intentar cargarlos.
async function contarFaltantes(mensajes, almacen) {
  let n = 0;
  for (const m of mensajes) {
    if (esMedio(m) && m.sinMedio && !(await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype }))) n++;
  }
  return n;
}

// Deja en cada audio o imagen su texto (`textoMedia`), bajando el archivo una vez si falta.
export async function transcribirMedios({ mensajes, almacen, evolution, medios, avanza }) {
  const { apiKey, model, fetchFn, transcribirLocal, openrouter } = medios;
  const procesarMensaje = async (m) => {
    if (!esMedio(m)) return;
    // Historial de WhatsApp: solo se transcribe si ya se recuperó el archivo.
    if (m.sinMedio && !(await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype }))) return;
    try {
      const procesar = (ruta, mimetype) => procesarMedio({ tipo: m.tipo, ruta, mimetype, apiKey, model, fetchFn, transcribirLocal, openrouter });
      const hallado = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
      try {
        m.textoMedia = await procesar(
          hallado?.ruta ?? almacen.rutaMedio({ mediaId: m.mediaId, mimetype: m.mimetype }),
          hallado?.mimetype ?? m.mimetype,
        );
      } catch (e) {
        // Solo si el archivo no existe (la transcripción en caché se usa antes de leerlo).
        if (!evolution || e.cause?.code !== 'ENOENT') throw e;
        const d = await evolution.descargarMedia(m.mediaId, m.chat);
        const mimetype = m.mimetype || d.mimetype;
        const ruta = await almacen.guardarMedio({ chat: m.chat, mediaId: m.mediaId, mimetype, buffer: d.buffer });
        m.textoMedia = await procesar(ruta, mimetype);
      }
    } catch {
      m.textoMedia = 'no se pudo procesar';
    }
  };
  // Varias transcripciones a la vez: con decenas de audios, una por una no cabe en el tiempo que aguanta el túnel.
  const pendientes = [...mensajes];
  const totalMedios = mensajes.filter(esMedio).length;
  let hechos = 0;
  if (totalMedios > 0) avanza('transcribiendo', { hecho: 0, total: totalMedios });
  await Promise.all(Array.from({ length: SIMULTANEOS }, async () => {
    for (let m = pendientes.shift(); m; m = pendientes.shift()) {
      await procesarMensaje(m);
      if (esMedio(m)) avanza('transcribiendo', { hecho: ++hechos, total: totalMedios });
    }
  }));
}

async function generarUnReporte({ chat, nombre, desde, hasta, regenerar, almacen, vigilados, medios, dirReportes, evolution, nombres, recuperar, topeRecuperar = TOPE_RECUPERAR, presupuestoMs = PRESUPUESTO_MS, avanza = () => {} }) {
  // Primero el rechazo: antes de leer mensajes o mandar nada a Gemini.
  if (!(await vigilados.esVigilado(chat))) throw new Error('chat no vigilado');

  // Cada resumen cuesta: si ya existe uno de ese chat y periodo se devuelve ese. Solo se genera otro si se pide
  // explícitamente (regenerar). Los mensajes que llegaron después se cuentan para avisarlo.
  if (!regenerar) {
    const previo = await buscarReporte({ dir: dirReportes, chat, desde, hasta });
    if (previo) {
      const ahora = (await almacen.leer({ chat, desde, hasta })).length;
      return { id: previo.id, url: `/reportes/${previo.id}`, reutilizado: true, creado: previo.creado, nuevos: Math.max(0, ahora - previo.mensajes) };
    }
  }

  const { apiKey, model, fetchFn } = medios;
  const mensajes = await almacen.leer({ chat, desde, hasta });

  if (recuperar) await cargarDelHistorial({ chat, mensajes, almacen, recuperar, tope: topeRecuperar, presupuestoMs, avanza });

  await transcribirMedios({ mensajes, almacen, evolution, medios, avanza });
  const faltantes = recuperar ? await contarFaltantes(mensajes, almacen) : 0;
  const aviso = faltantes > 0
    ? `${faltantes} ${faltantes === 1 ? 'audio o imagen del historial no se incluye' : 'audios o imágenes del historial no se incluyen'} en el resumen. Al resumir se cargan solos hasta ${topeRecuperar}, los más recientes; para el resto ábrelos en la conversación y pulsa «Cargar».`
    : '';

  // A Gemini le llegan nombres de personas, no números internos de WhatsApp.
  const mapaNombres = await Promise.resolve(nombres?.()).catch(() => undefined);
  const conNombre = conNombres(mensajes, mapaNombres);
  avanza('resumiendo');
  let respaldo = '';
  const alResponder = ({ proveedor, saltados }) => {
    if (saltados.length > 0) respaldo = `Resumido con ${nombreProveedor(proveedor)} porque ${saltados.map(nombreProveedor).join(' y ')} no respondió.`;
  };
  const salida = await resumir({ mensajes: conNombre, apiKey, model, fetchFn, contacto: nombre, ia: medios.ia, alResponder });
  // Si el periodo no tiene mensajes, el reporte dice de qué fechas sí hay.
  let guardados = null;
  if (mensajes.length === 0) {
    const todos = await almacen.leer({ chat });
    if (todos.length > 0) guardados = { primero: todos[0].fecha, ultimo: todos[todos.length - 1].fecha };
  }
  const id = nuevoIdReporte(); // se conoce antes de escribir para que la conversación pueda volver a este reporte
  const enlaceConversacion = `/conversacion?${new URLSearchParams({ chat, desde, hasta, reporte: id })}`;
  // Con resumen estructurado se guardan sus datos (resumen + conversación) para armar el paquete del agente.
  // Primero los datos y luego la página, para que sus botones nunca apunten a algo que no existe.
  avanza('guardando');
  const conversacion = typeof salida !== 'string' && mensajes.length > 0 ? await compactarConversacion(conNombre, almacen) : undefined;
  if (conversacion) {
    await guardarDatosReporte({ dir: dirReportes, id, datos: { id, chat, nombre: nombre || '', desde, hasta, creado: new Date().toISOString(), version: pkg.version, resumen: salida, conversacion } });
  }
  const html = renderReporte({ chat, nombre, desde, hasta, conversacion, paqueteId: conversacion ? id : undefined, ...(typeof salida === 'string' ? { markdown: salida } : { resumen: salida }), mensajes: mensajes.length, guardados, version: pkg.version, enlaceConversacion, aviso: [aviso, respaldo].filter(Boolean).join(' ') });
  await guardarReporte({ dir: dirReportes, html, id });
  // Un periodo sin mensajes no costó nada y no se reutiliza: en cuanto lleguen mensajes se puede resumir.
  if (mensajes.length > 0) await registrarReporte({ dir: dirReportes, entrada: { id, chat, desde, hasta, creado: new Date().toISOString(), mensajes: mensajes.length } });
  return { id, url: `/reportes/${id}` };
}

// En qué va una generación (fase y contadores), para que el panel lo muestre mientras espera. Está en memoria:
// solo existe mientras se genera. Una generación con cualquier variante de "regenerar" comparte la misma entrada.
const progresos = new Map();
const claveProgreso = ({ chat, desde, hasta }) => JSON.stringify([chat, desde, hasta]);
export function progresoReporte(periodo) {
  const p = progresos.get(claveProgreso(periodo));
  return p ? { ...p } : null;
}

// Dos peticiones iguales a la vez (doble clic, reintento del túnel) comparten una sola generación.
const enCurso = new Map();
export function generarReporte(args) {
  const { chat, desde, hasta, dirReportes } = args;
  const regenerar = args.regenerar === true;
  const clave = JSON.stringify([dirReportes, chat, desde, hasta, regenerar]);
  if (enCurso.has(clave)) return enCurso.get(clave);
  const pk = claveProgreso({ chat, desde, hasta });
  const inicio = Date.now();
  progresos.set(pk, { fase: 'preparando', inicio });
  const avanza = (fase, datos = {}) => progresos.set(pk, { fase, inicio, ...datos });
  const trabajo = generarUnReporte({ ...args, regenerar, avanza }).finally(() => { enCurso.delete(clave); progresos.delete(pk); });
  enCurso.set(clave, trabajo);
  return trabajo;
}
