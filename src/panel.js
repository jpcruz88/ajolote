// Rutas del panel web: la lista de chats guardados, la página de cada chat y el pedido de resúmenes.
// Se alcanza por el tunel de Cloudflare protegido con Access; no usa apikey. Las páginas viven en panel-pagina.js.
import { pagina, paginaChat, paginaVideo, paginaPreguntar, paginaAjustes, paginaNombres, paginaGuardados, paginaOcultos, paginaBorradores } from './panel-pagina.js';
import { urlValida } from './video.js';
import { periodoRecordado } from './periodo-recordado.js';
import { inicioDelDia, finDelDia, diaLocal, FECHA } from './fechas.js';
import { escaparHtml } from './reporte.js';
import { TEXTO_AVISO, TEXTO_AVISO_CON_RESPALDO } from './estado-gemini.js';
import pkg from '../package.json' with { type: 'json' };
import { esNombre } from './nombres.js';
import { parejasDelMismoContacto } from './chats.js';
import { PASOS_PREGUNTAR } from './preguntar.js';

const AVISO_DESCONECTADO = 'WhatsApp está desconectado: no se puede cargar la lista de contactos. Los chats guardados y sus reportes siguen disponibles.';
export const AVISO_SESION_CERRADA = 'WhatsApp está desconectado: no llegan mensajes nuevos. En la Mac abre http://127.0.0.1:8080/manager y escanea el QR otra vez.';
export const AVISO_GEMINI = TEXTO_AVISO;
export const AVISO_GEMINI_CON_RESPALDO = TEXTO_AVISO_CON_RESPALDO;
const es429 = (e) => /\b429\b/.test(String(e?.message));
// Respaldo cuando Evolution no nombra el chat: el nombre con que escribe la otra persona (ver almacen.resumenChats).
const nombreEnMensajes = (c) => (esNombre(c?.nombreEnMensajes) ? c.nombreEnMensajes : undefined);

export function crearPanel({ almacen, evolution, nombres, generar, video, sincronizacion, estadoGemini, uso, ia, ordenIA, preguntar, conversaciones, marcas, claves, apodos, guardados, propio, borrarReportes = async () => {}, reportes = async () => [], alMarcar = () => {}, borradores, envio, marcasAgente, ahora = () => new Date() }) {
  let videoEnCurso = false;
  const avances = new Map(); // token de la pregunta -> { etapa, total, texto }
  const FORMA_TOKEN = /^[\w-]{8,40}$/;
  // jid -> nombre, de los contactos y grupos de Evolution y del mapa de nombres. Si Evolution no responde, ok=false.
  async function leerNombres({ conApodos = true } = {}) {
    const mapa = new Map();
    let ok = true;
    try {
      for (const c of await evolution.listarChats()) if (esNombre(c.nombre)) mapa.set(c.jid, c.nombre);
    } catch {
      ok = false;
    }
    if (nombres) {
      try {
        for (const [jid, n] of await nombres()) if (esNombre(n) && !mapa.has(jid)) mapa.set(jid, n);
      } catch { /* los nombres son un extra */ }
    }
    // Los nombres puestos a mano valen más que los de WhatsApp.
    if (conApodos) for (const [jid, n] of apodos?.mapa() ?? []) mapa.set(jid, n);
    return { mapa, ok };
  }

  async function nombreDe(c, mapa) {
    for (const forma of await almacen.formas(c.chat)) if (mapa.has(forma)) return mapa.get(forma);
    if (c.esGrupo) return 'Grupo sin nombre';
    if (nombreEnMensajes(c)) return nombreEnMensajes(c);
    const id = c.chat.split('@')[0];
    return `Contacto sin nombre (…${id.slice(-4)})`;
  }

  const numeroDe = (c) => (c.chat.endsWith('@s.whatsapp.net') ? `+${c.chat.split('@')[0]}` : '');

  async function encontrar(chat) {
    const formas = await almacen.formas(chat);
    return (await almacen.resumenChats()).find((c) => formas.includes(c.chat) || c.chat === chat) ?? null;
  }

  const noEncontrado = () => ({
    estado: 404,
    html: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Chat no encontrado</title></head><body style="font:16px/1.5 system-ui;max-width:560px;margin:48px auto;padding:0 16px"><h1>No hay mensajes de ese chat</h1><p>Puede que el enlace esté incompleto o que aún no haya llegado ningún mensaje.</p><p><a href="/">Volver a todos los chats</a></p></body></html>`,
  });

  // La lista que se ve a la izquierda, igual en la pantalla inicial y en cada chat.
  async function armarLista(mapa) {
    const chats = [];
    const conBorrador = new Set();
    for (const b of await borradores?.pendientes() ?? []) for (const f of await almacen.formas(b.chat)) conBorrador.add(f);
    for (const c of await almacen.resumenChats()) {
      chats.push({ borrador: conBorrador.has(c.chat), jid: c.chat, nombre: await nombreDe(c, mapa), numero: numeroDe(c), esGrupo: c.esGrupo, total: c.total, ultimo: c.ultimo });
    }
    return chats;
  }

  async function listaDeChats(mapa) {
    const chats = await armarLista(mapa);
    // La misma persona como número y como @lid: se une una vez y queda recordado.
    const parejas = almacen.unirAlias ? parejasDelMismoContacto(chats) : [];
    if (parejas.length === 0) return chats;
    for (const [lid, numero] of parejas) await almacen.unirAlias(lid, numero);
    return armarLista(mapa);
  }

  // Los avisos que se ven en todas las pantallas: el de WhatsApp y, si aplica, el de Gemini.
  const avisoGemini = () => (claves?.actual('openrouter') ? AVISO_GEMINI_CON_RESPALDO : AVISO_GEMINI);
  const avisos = (...extra) => [...extra, estadoGemini?.sinSaldo() ? avisoGemini() : ''].filter(Boolean).join(' ');

  async function verInicio() {
    const { mapa, ok } = await leerNombres();
    const chats = await listaDeChats(mapa);
    // Evolution puede estar arriba con la sesión cerrada: la lista sale de su base y no avisa. Si el estado no se lee, no se avisa.
    const cerrada = (await evolution.estadoConexion?.().catch(() => 'open')) === 'close';
    return { estado: 200, html: pagina(chats, pkg.version, avisos(cerrada ? AVISO_SESION_CERRADA : ok ? '' : AVISO_DESCONECTADO), ahora()) };
  }

  async function verSincronizacion() {
    const vacia = { estado: 'sin-datos', progreso: null, faltanMin: null, guardados: 0, recibidos: 0, hace: 0, error: null };
    return { estado: 200, cuerpo: sincronizacion ? await sincronizacion.leer() : vacia };
  }

  async function verUso() {
    const vacio = { mes: { llamadas: 0, costo: 0, porTipo: {} }, hoy: { llamadas: 0, costo: 0 } };
    return { estado: 200, cuerpo: uso ? await uso.resumen().catch(() => vacio) : vacio };
  }

  async function verChat({ consulta }) {
    const jid = new URLSearchParams(consulta).get('chat');
    const c = jid ? await encontrar(jid) : null;
    if (!c) return noEncontrado();
    const { mapa } = await leerNombres();
    const hoy = diaLocal(ahora().toISOString()) === diaLocal(c.ultimo);
    const chats = await listaDeChats(mapa);
    // Lo ya generado queda a la vista (abrirlo no gasta), con cuántos mensajes llegaron después.
    const previos = (await reportes(await almacen.formas(c.chat))).slice(0, 10);
    const fechas = previos.length ? (await almacen.leer({ chat: c.chat })).map((m) => Date.parse(m.fecha)) : [];
    const resumenes = previos.map((r) => ({ ...r, nuevos: Math.max(0, fechas.filter((t) => t >= Date.parse(r.desde) && t <= Date.parse(r.hasta)).length - r.mensajes) }));
    let responde;
    if (envio && /@(s\.whatsapp\.net|g\.us|lid)$/.test(c.chat)) {
      const visibles = await marcasAgente.leer();
      const formas = await almacen.formas(c.chat);
      responde = await almacen.confirmado?.(c.chat) === false ? { sinConfirmar: true, muestra: await almacen.porConfirmar(c.chat) }
        : { borrador: await borradores.porChat(formas), agente: formas.some((f) => visibles.has(f)) };
    }
    return { estado: 200, html: paginaChat({ responde, resumenes, recordado: periodoRecordado(previos[0], ahora()), renombrable: Boolean(apodos), incluido: marcas ? (await marcas.leer()).has(c.chat) : undefined, jid: c.chat, nombre: await nombreDe(c, mapa), esGrupo: c.esGrupo, total: c.total, primero: c.primero, ultimo: c.ultimo, hoy }, pkg.version, ahora(), chats, avisos()) };
  }

  async function verVideo() {
    const { mapa } = await leerNombres();
    return { estado: 200, html: paginaVideo(await listaDeChats(mapa), pkg.version, ahora()) };
  }

  async function resumirEnlace({ cuerpo }) {
    const url = cuerpo?.url;
    if (typeof url !== 'string' || !urlValida(url)) return { estado: 400, cuerpo: { error: 'Pega un enlace de Instagram que empiece con https://www.instagram.com/' } };
    if (videoEnCurso) return { estado: 429, cuerpo: { error: 'Ya hay un video en proceso. Espera a que termine.' } };
    videoEnCurso = true;
    try {
      return { estado: 200, cuerpo: { resumen: await video(url) } };
    } catch (e) {
      return { estado: 502, cuerpo: { error: es429(e) ? AVISO_GEMINI : e.message } };
    } finally {
      videoEnCurso = false;
    }
  }

  async function pedirResumen({ cuerpo }) {
    const { chat, desde, hasta } = cuerpo ?? {};
    if (typeof chat !== 'string' || !chat) return { estado: 400, cuerpo: { error: 'chat requerido' } };
    if (!FECHA.test(String(desde)) || !FECHA.test(String(hasta))) {
      return { estado: 400, cuerpo: { error: 'fechas AAAA-MM-DD requeridas' } };
    }
    // El nombre sale de la lista en memoria; si Evolution no responde, el reporte sigue sin nombre.
    const { mapa } = await leerNombres();
    const nombre = (await almacen.formas(chat)).map((f) => mapa.get(f)).find(Boolean) ?? nombreEnMensajes(await encontrar(chat));
    try {
      // Solo un true explícito vuelve a generar (y a gastar); si ya hay un resumen de ese periodo se devuelve ese.
      const r = await generar({ chat, nombre, desde: inicioDelDia(desde), hasta: finDelDia(hasta), regenerar: cuerpo?.regenerar === true });
      return { estado: 200, cuerpo: r.reutilizado ? { url: r.url, reutilizado: true, creado: r.creado, nuevos: r.nuevos } : { url: r.url } };
    } catch (e) {
      if (e.sinProveedor) return { estado: 502, cuerpo: { error: e.message } };
      if (es429(e)) return { estado: 502, cuerpo: { error: AVISO_GEMINI } };
      throw e;
    }
  }

  async function verIA() {
    return { estado: 200, cuerpo: { proveedores: ia ? await ia.estado() : [] } };
  }

  async function ordenarIA({ cuerpo }) {
    if (!Array.isArray(cuerpo?.orden) || !ordenIA) return { estado: 400, cuerpo: { error: 'orden requerido' } };
    await ordenIA.guardar(cuerpo.orden);
    return verIA();
  }

  async function verAjustes() {
    const { mapa } = await leerNombres();
    return { estado: 200, html: paginaAjustes(await listaDeChats(mapa), pkg.version, Boolean(video), ahora()) };
  }

  // Los nombres que da WhatsApp (sin los puestos a mano) junto al campo para escribir el propio.
  async function verNombres() {
    const { mapa } = await leerNombres({ conApodos: false });
    const propios = apodos.mapa();
    const personas = (await listaDeChats(mapa)).filter((c) => !c.esGrupo).map((c) => ({ ...c, apodo: propios.get(c.jid) ?? '' }));
    const { mapa: conPropios } = await leerNombres();
    return { estado: 200, html: paginaNombres(await listaDeChats(conPropios), personas, pkg.version, ahora()) };
  }

  async function verPreguntar() {
    const { mapa } = await leerNombres();
    const marcados = await marcas.leer();
    return { estado: 200, html: paginaPreguntar(await listaDeChats(mapa), marcados.size, pkg.version, ahora()) };
  }

  async function responder({ cuerpo }) {
    const pregunta = typeof cuerpo?.pregunta === 'string' ? cuerpo.pregunta.trim().slice(0, 1000) : '';
    if (!pregunta) return { estado: 400, cuerpo: { error: 'Escribe una pregunta' } };
    // El historial sale de lo guardado, no de lo que mande la página.
    const previa = typeof cuerpo.id === 'string' ? await conversaciones.obtener(cuerpo.id) : null;
    if (cuerpo.id && !previa) return { estado: 404, cuerpo: { error: 'Esa conversación ya no existe' } };
    const historial = (previa?.mensajes ?? []).slice(-6).map((m) => ({ pregunta: m.pregunta, respuesta: m.respuesta }));
    const token = typeof cuerpo.token === 'string' && FORMA_TOKEN.test(cuerpo.token) ? cuerpo.token : null;
    try {
      const r = await preguntar({ pregunta, historial, alAvanzar: (etapa, texto) => { if (token) avances.set(token, { etapa, total: PASOS_PREGUNTAR, texto }); } });
      const guardada = await conversaciones.agregar({ id: previa?.id, pregunta, respuesta: r.respuesta, fuentes: r.fuentes });
      return { estado: 200, cuerpo: { id: guardada.id, ...r } };
    } catch (e) {
      if (e.sinProveedor) return { estado: 502, cuerpo: { error: e.message } };
      if (es429(e)) return { estado: 502, cuerpo: { error: AVISO_GEMINI } };
      throw e;
    } finally {
      if (token) avances.delete(token);
    }
  }

  async function verProgreso({ consulta }) {
    const token = new URLSearchParams(consulta).get('token') ?? '';
    if (!FORMA_TOKEN.test(token)) return { estado: 400, cuerpo: { error: 'token no válido' } };
    return { estado: 200, cuerpo: avances.get(token) ?? { etapa: 0, total: PASOS_PREGUNTAR, texto: '' } };
  }

  async function listarConversaciones() {
    return { estado: 200, cuerpo: { conversaciones: await conversaciones.listar() } };
  }

  async function verConversacion({ consulta }) {
    const c = await conversaciones.obtener(new URLSearchParams(consulta).get('id') ?? '');
    return c ? { estado: 200, cuerpo: c } : { estado: 404, cuerpo: { error: 'no encontrada' } };
  }

  async function borrarConversacion({ cuerpo }) {
    if (typeof cuerpo?.id !== 'string') return { estado: 400, cuerpo: { error: 'id requerido' } };
    await conversaciones.borrar(cuerpo.id);
    return { estado: 200, cuerpo: { borrada: true } };
  }

  async function marcarChat({ cuerpo }) {
    if (typeof cuerpo?.chat !== 'string' || !cuerpo.chat || typeof cuerpo.incluir !== 'boolean') return { estado: 400, cuerpo: { error: 'chat e incluir requeridos' } };
    await marcas.marcar(cuerpo.chat, cuerpo.incluir);
    if (cuerpo.incluir) alMarcar();
    return { estado: 200, cuerpo: { incluido: cuerpo.incluir } };
  }

  // Ocultar, eliminar o volver a mostrar un chat. Al quitarlo deja de contar para «Preguntar».
  async function quitarChat({ cuerpo }) {
    const { chat, accion } = cuerpo ?? {};
    if (typeof chat !== 'string' || !chat || !['ocultar', 'eliminar', 'volver'].includes(accion)) return { estado: 400, cuerpo: { error: 'chat y acción requeridos' } };
    if (accion === 'volver') {
      await almacen.restaurar(chat);
      return { estado: 200, cuerpo: { hecho: true } };
    }
    const c = await encontrar(chat);
    if (!c) return { estado: 404, cuerpo: { error: 'no encontrado' } };
    const formas = await almacen.formas(c.chat);
    const nombre = await nombreDe(c, (await leerNombres()).mapa);
    if (marcasAgente) for (const forma of formas) await marcasAgente.marcar(forma, false);
    await borradores?.descartarDe(formas);
    if (marcas) for (const forma of formas) await marcas.marcar(forma, false);
    if (accion === 'ocultar') await almacen.ocultar(c.chat, nombre);
    else {
      await almacen.eliminar(c.chat, nombre);
      await borrarReportes(formas);
    }
    return { estado: 200, cuerpo: { hecho: true } };
  }

  // Une de verdad dos formas de un contacto que solo coincidían por el nombre: lo decide el usuario.
  async function confirmarPersona({ cuerpo }) {
    if (typeof cuerpo?.chat !== 'string' || !cuerpo.chat) return { estado: 400, cuerpo: { error: 'chat requerido' } };
    const c = await encontrar(cuerpo.chat);
    if (!c) return { estado: 404, cuerpo: { error: 'no encontrado' } };
    await almacen.confirmar(c.chat);
    return { estado: 200, cuerpo: { hecho: true } };
  }

  async function marcarAgente({ cuerpo }) {
    if (typeof cuerpo?.chat !== 'string' || !cuerpo.chat || typeof cuerpo.visible !== 'boolean') return { estado: 400, cuerpo: { error: 'chat y visible requeridos' } };
    // Un chat oculto o eliminado no se puede abrir al agente.
    if (cuerpo.visible && !await encontrar(cuerpo.chat)) return { estado: 404, cuerpo: { error: 'no encontrado' } };
    for (const forma of await almacen.formas(cuerpo.chat)) await marcasAgente.marcar(forma, cuerpo.visible);
    if (cuerpo.visible) alMarcar();
    return { estado: 200, cuerpo: { visible: cuerpo.visible } };
  }

  // El único envío: con un toque en el panel, sobre el texto que se está viendo.
  async function enviar({ cuerpo }) {
    const { id, chat, texto, intento } = cuerpo ?? {};
    try {
      await envio.enviar({ id, chat, texto, intento });
    } catch (e) {
      const estado = e.entrada ? 400 : e.conflicto ? 409 : e.envio ? 502 : null;
      if (!estado) throw e;
      return { estado, cuerpo: { error: e.message } };
    }
    return { estado: 200, cuerpo: { enviado: true } };
  }

  async function descartarBorrador({ cuerpo }) {
    if (typeof cuerpo?.id !== 'string') return { estado: 400, cuerpo: { error: 'id requerido' } };
    if (!await borradores.descartar(cuerpo.id)) return { estado: 409, cuerpo: { error: 'Ese borrador ya se envió o cambió. Recarga la página.' } };
    return { estado: 200, cuerpo: { descartado: true } };
  }

  async function verBorradores() {
    const { mapa } = await leerNombres();
    const chats = await listaDeChats(mapa);
    const items = [];
    for (const b of await borradores.pendientes()) {
      const mensajes = await almacen.leer({ chat: b.chat });
      const corto = (m) => ({ quien: m.propio ? 'Tú' : m.nombre || 'Alguien', texto: m.texto || `[${m.tipo}]` });
      const recientes = mensajes.slice(-3).map(corto);
      const original = b.responde && mensajes.find((m) => m.id === b.responde);
      const formas = await almacen.formas(b.chat);
      items.push({ ...b, nombre: chats.find((c) => formas.includes(c.jid))?.nombre ?? 'Chat', recientes, citado: original ? corto(original) : null });
    }
    return { estado: 200, html: paginaBorradores(chats, items, pkg.version, ahora()) };
  }

  async function verOcultos() {
    const { mapa } = await leerNombres();
    return { estado: 200, html: paginaOcultos(await armarLista(mapa), await almacen.fuera(), pkg.version, ahora()) };
  }

  async function ponerClave({ cuerpo }) {
    try {
      if (cuerpo?.clave === '') await claves.quitar(cuerpo.id);
      else await claves.guardar(cuerpo?.id, cuerpo?.clave);
    } catch (e) {
      if (e.entrada) return { estado: 400, cuerpo: { error: e.message } };
      throw e;
    }
    return verIA();
  }

  async function ponerApodo({ cuerpo }) {
    try {
      await apodos.poner(cuerpo?.jid, cuerpo?.nombre);
    } catch (e) {
      if (e.entrada) return { estado: 400, cuerpo: { error: e.message } };
      throw e;
    }
    return { estado: 200, cuerpo: { guardado: true } };
  }

  async function verGuardados() {
    const { mapa } = await leerNombres();
    const aviso = propio && !await propio() ? 'No se pudo identificar tu número: revisa que WhatsApp esté conectado.' : '';
    return { estado: 200, html: paginaGuardados(await armarLista(mapa), await guardados.listar(), await guardados.contar(), pkg.version, ahora(), aviso) };
  }

  async function accionGuardado({ cuerpo }) {
    const { id, accion } = cuerpo ?? {};
    const acciones = {
      visto: () => guardados.marcarVisto(id, true),
      'no-visto': () => guardados.marcarVisto(id, false),
      reintentar: () => guardados.reintentar(id),
      abrir: () => guardados.abrir(id),
    };
    if (!/^[0-9a-f]{12}$/.test(String(id)) || !Object.hasOwn(acciones, accion)) return { estado: 400, cuerpo: { error: 'id y acción requeridos' } };
    if (!await acciones[accion]()) return { estado: 404, cuerpo: { error: 'no encontrado' } };
    // Lo que se pide a mano se procesa ya, sin hacer esperar a la página.
    if (accion === 'reintentar' || accion === 'abrir') guardados.procesarPendientes().catch((e) => console.error('guardados:', e.message));
    return { estado: 200, cuerpo: { hecho: true } };
  }

  const rutas = {
    ...(guardados ? { 'GET /guardados': verGuardados, 'POST /guardados/accion': accionGuardado } : {}),
    ...(apodos ? { 'POST /apodos': ponerApodo, 'GET /nombres': verNombres } : {}),
    ...(claves ? { 'POST /ia/clave': ponerClave } : {}),
    ...(envio ? { 'POST /enviar': enviar, 'GET /borradores': verBorradores, 'POST /borradores/descartar': descartarBorrador, 'POST /agente/marca': marcarAgente } : {}),
    'GET /ajustes': verAjustes,
    'GET /ocultos': verOcultos,
    'POST /chat/fuera': quitarChat,
    'POST /chat/confirmar': confirmarPersona,
    ...(preguntar ? { 'GET /preguntar': verPreguntar, 'POST /preguntar': responder, 'GET /preguntar/conversaciones': listarConversaciones, 'GET /preguntar/progreso': verProgreso, 'GET /preguntar/conversacion': verConversacion, 'POST /preguntar/borrar': borrarConversacion } : {}),
    ...(marcas ? { 'POST /preguntar/marca': marcarChat } : {}),
    'GET /ia': verIA,
    'POST /ia': ordenarIA,
    'GET /': verInicio,
    'GET /sincronizacion': verSincronizacion,
    'GET /uso': verUso,
    'GET /chat': verChat,
    ...(video ? { 'GET /video': verVideo, 'POST /video/resumen': resumirEnlace } : {}),
    'POST /resumen': pedirResumen,
  };

  return async function manejar({ metodo, ruta, consulta = '', cuerpo }) {
    const atender = rutas[`${metodo} ${ruta}`];
    return atender ? atender({ consulta, cuerpo }) : { estado: 404, cuerpo: { error: 'no encontrado' } };
  };
}
