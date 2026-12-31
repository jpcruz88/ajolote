import { pathToFileURL } from 'node:url';
// Servidor HTTP: recibe webhooks de Evolution y sirve resúmenes.
// Solo envía a WhatsApp cuando el dueño toca «Enviar» en el panel (ver envio.js).
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { parsearEventoEvolution, parsearHistorial } from './parse.js';
import { Almacen } from './almacen.js';
import { TodosLosChats } from './vigilados.js';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { crearPanel } from './panel.js';
import { crearClienteEvolution } from './evolution.js';
import { conCache } from './cache.js';
import { crearIA, crearOrden } from './ia.js';
import { crearClaves } from './claves.js';
import { crearConversaciones } from './conversaciones.js';
import { crearApodos } from './apodos.js';
import { crearMarcas, crearPreguntar, crearTranscriptorDeMarcados } from './preguntar.js';
import { crearMemoriaGrupos } from './nombres-grupos.js';
import pkg from '../package.json' with { type: 'json' };
import { crearConversacion } from './conversacion.js';
import { crearMedios } from './medios-http.js';
import { crearAvatares } from './avatares.js';
import { leerDatosReporte, borrarReportesDe, listarReportes } from './reporte.js';
import { markdownAgente, crearPaquete } from './agente.js';
import { diaLocal, inicioDelDia, finDelDia } from './fechas.js';
import { crearRecuperacion } from './recuperar.js';
import { crearTranscripcion } from './transcribir.js';
import { crearEstadoGemini } from './estado-gemini.js';
import { crearUso } from './uso-gemini.js';
import { buscarFfmpeg, convertirAM4a } from './audio.js';
import { buscarWhisper, crearWhisperLocal } from './whisper-local.js';
import { generarReporte, progresoReporte, transcribirMedios } from './reportar.js';
import { leerConfig } from './config.js';
import { crearVerificadorAccess } from './access.js';
import { PALETA_CSS, DETECTAR_MARCO } from './estilos.js';
import { crearClienteInstagram, iniciarInstagram, leerNombresInstagram } from './instagram.js';
import { descargarVideo, resumirVideo, publicacionInstagram, resumirYoutube } from './video.js';
import { descargar } from './descarga-segura.js';
import { crearProcesador } from './procesar-enlace.js';
import { crearGuardados } from './guardados.js';
import { fichasDeReporte, seccionEnlaces } from './enlaces-reporte.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { crearBorradores } from './borradores.js';
import { crearPausa, crearEnvio, crearRegistroEnvios } from './envio.js';
import { crearApiAgente, leerClaveAgente } from './api-agente.js';
import { crearRelevo, crearHerdr } from './relevo.js';
import { crearTerceros, crearSilencios } from './terceros.js';
import { execFile } from 'node:child_process';
import { crearSincronizacion } from './sincronizacion.js';
import { crearVigilante } from './vigilante.js';
import { tmpdir, homedir } from 'node:os';

function igual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

// Notificación de macOS con texto fijo (sin datos de chats). Si falla, solo queda el aviso del panel.
export function avisarEnMac(texto) {
  execFile('osascript', ['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title "Gandalf"', '-e', 'end run', texto], () => {});
}

export function crearManejador({ almacen, secreto, evolution, avisar = () => {}, sincronizacion, alGuardarPropio = () => {} }) {
  return async function manejar({ metodo, ruta, cabeceras = {}, cuerpo }) {
    if (!igual(cabeceras.apikey, secreto)) return { estado: 401, cuerpo: { error: 'no autorizado' } };

    if (metodo === 'POST' && ruta === '/webhook/evolution') {
      if (cuerpo?.event === 'connection.update') {
        // Al conectar, la sesión queda "activa" y el celular deja de recibir notificaciones: se baja a no disponible.
        if (cuerpo.data?.state === 'open' && evolution?.marcarNoDisponible) {
          await evolution.marcarNoDisponible().catch(() => console.error('no se pudo marcar la sesión como no disponible'));
        }
        if (cuerpo.data?.state === 'close') {
          if (sincronizacion && (await sincronizacion.leer()).estado === 'sincronizando') {
            await sincronizacion.registrarError('WhatsApp se desconectó durante la sincronización').catch(() => {});
          }
          console.error('WhatsApp desconectado: hay que escanear el QR otra vez');
          try { avisar('WhatsApp está desconectado: no llegan mensajes. Escanea el QR otra vez en http://127.0.0.1:8080/manager'); } catch { /* el aviso es un extra */ }
        }
        return { estado: 200, cuerpo: { ok: true } };
      }
      if (cuerpo?.event === 'messages.set') {
        // Historial al vincular: se guarda el de todos los chats.
        const recibidos = parsearHistorial(cuerpo);
        let guardado;
        try {
          guardado = await almacen.guardarLoteDetallado(recibidos);
        } catch (e) {
          // Texto fijo: el error real puede traer rutas o nombres. El webhook falla y Evolution reintenta.
          await sincronizacion?.registrarError('No se pudieron guardar los mensajes de un lote del historial').catch(() => {});
          throw e;
        }
        const { nuevos, actualizados } = guardado;
        // El porcentaje (0 a 100) de la ronda en curso lo agrega Evolution al cuerpo del webhook.
        await sincronizacion?.registrarLote({ recibidos: recibidos.length, nuevos, progreso: cuerpo.progress }).catch(() => console.error('no se pudo anotar el progreso de la sincronización'));
        if (recibidos.length > 0) console.log('historial importado:', nuevos, 'de', recibidos.length, `(${actualizados} completados con datos de descarga)`);
        return { estado: 200, cuerpo: { ok: true, guardados: nuevos, actualizados } };
      }
      const m = parsearEventoEvolution(cuerpo);
      if (!m) return { estado: 200, cuerpo: { ok: true } };
      // Todo (guardar, medio, descarga) va bajo el mismo chat. Estados, difusiones y canales no son chats.
      const chat = await almacen.resolverChat(m);
      if (!chat) return { estado: 200, cuerpo: { ok: true } };
      m.chat = chat;
      const nuevo = await almacen.guardar(m);
      if (nuevo && m.propio) alGuardarPropio(chat);
      if (nuevo && (m.tipo === 'audio' || m.tipo === 'imagen' || m.tipo === 'documento')) {
        // Con webhook.base64 el medio viaja en el payload: no se descarga nada de Evolution.
        const embebido = m.base64 ? Buffer.from(m.base64, 'base64') : null;
        try {
          if (embebido && embebido.length > 0) {
            await almacen.guardarMedio({ chat, mediaId: m.mediaId, mimetype: m.mimetype, buffer: embebido });
          } else if (evolution) {
            // Respaldo: sin base64 en el payload. El mimetype parseado manda (reportar lo usa para
            // leer); el de Evolution es el respaldo.
            const { buffer, mimetype } = await evolution.descargarMedia(m.mediaId, chat);
            await almacen.guardarMedio({ chat, mediaId: m.mediaId, mimetype: m.mimetype || mimetype, buffer });
          }
        } catch {
          // No se registra el texto del error: puede contener URLs, claves o el contenido.
          console.error('descarga de medio fallida', m.mediaId);
        }
      }
      return { estado: 200, cuerpo: { ok: true } };
    }

    return { estado: 404, cuerpo: { error: 'no encontrado' } };
  };
}

// Sirve un reporte guardado. El id solo admite [a-z0-9-] (base36 + hash hex): sin traversal.
export async function servirReporte({ dirReportes, id, enlaces }) {
  if (!/^[a-z0-9-]+$/.test(String(id ?? ''))) return { estado: 404, cuerpo: { error: 'no encontrado' } };
  try {
    const html = await readFile(join(dirReportes, `${id}.html`), 'utf8');
    // Los reportes anteriores a las negritas guardaron los ** tal cual: se corrigen al servirlos.
    let corregido = html.replace(/\*\*([^*<>\n]+?)\*\*/g, '<strong>$1</strong>');
    const datos = enlaces ? await leerDatosReporte({ dir: dirReportes, id }) : null;
    const seccion = datos ? seccionEnlaces(await enlaces(datos).catch(() => [])) : '';
    // Va tras «De qué trata»; en los reportes sin esa forma, al final.
    if (seccion) corregido = corregido.replace(corregido.includes('<div class="columnas">') ? '<div class="columnas">' : '</main>', (marca) => seccion + marca);
    // Paleta nueva y modo «dentro del panel» también para los reportes viejos.
    return { estado: 200, html: corregido.includes('</head>') ? corregido.replace('</head>', () => `<style>${PALETA_CSS}</style>\n${DETECTAR_MARCO}\n</head>`) : corregido };
  } catch {
    return { estado: 404, cuerpo: { error: 'no encontrado' } };
  }
}

// Paquete de contexto de un reporte para una IA: el resumen con su evidencia en texto (.md) o ese texto, la conversación
// completa y las imágenes en un zip (.zip). Sale de los datos que se guardaron al generar el reporte.
const sinAcentos = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'chat';
export async function servirPaquete({ dirReportes, almacen, id, ext, tarea = null, enlaces }) {
  const no = { estado: 404, cuerpo: { error: 'no encontrado' } };
  if (ext !== 'md' && ext !== 'zip') return no;
  const datos = await leerDatosReporte({ dir: dirReportes, id });
  if (!datos) return no;
  const fichas = enlaces && tarea === null ? await enlaces(datos).catch(() => []) : [];
  const base = `resumen-${sinAcentos(datos.nombre)}-${diaLocal(datos.desde) || 'periodo'}`;
  if (ext === 'md') {
    // ?tarea=N: solo esa tarea (con el panorama), para pasarle a una IA una sola cosa por hacer.
    let aEntregar = datos;
    let sufijo = '';
    if (tarea !== null) {
      const n = /^[1-9][0-9]{0,3}$/.test(tarea) ? Number(tarea) : 0;
      const una = datos.resumen?.tareas?.[n - 1];
      if (!una) return no;
      aEntregar = { ...datos, resumen: { ...datos.resumen, tareas: [una], temas: [], personal: [] } };
      sufijo = `-tarea-${n}`;
    }
    return { estado: 200, descarga: { tipo: 'text/markdown; charset=utf-8', nombre: `${base}${sufijo}.md`, datos: Buffer.from(markdownAgente(aEntregar, { enlaces: fichas })) } };
  }
  if (tarea !== null) return no;
  const nombre = `${base}.zip`;
  return { estado: 200, descarga: { tipo: 'application/zip', nombre, datos: await crearPaquete({ datos, almacen, enlaces: fichas }) } };
}

// En qué va la generación de ese chat y periodo. Se busca con el mismo inicio y fin de día con que la pide el panel;
// una fecha que no se entiende no es error: simplemente no hay nada en curso.
export function consultarProgreso({ chat, desde, hasta }, leer = progresoReporte) {
  try { return leer({ chat, desde: inicioDelDia(desde), hasta: finDelDia(hasta) }) ?? { fase: null }; } catch { return { fase: null }; }
}

// El webhook exige apikey; el panel y los reportes van por el tunel con Access.
// Defensa contra CSRF y DNS rebinding en las rutas del panel (no aplica al webhook).
export function crearRouter({ webhook, panel, agente, conversacion, medios, avatar, paquete, progreso, recuperar, transcribir, dirReportes, enlaces, hosts = [] }) {
  const permitidos = new Set(hosts.map((h) => h.toLowerCase()));
  return async function enrutar(peticion) {
    const { metodo, ruta, cabeceras = {} } = peticion;
    const camino = ruta.split('?')[0];
    if (camino === '/webhook/evolution') return webhook(peticion);
    if (!permitidos.has(String(cabeceras.host ?? '').toLowerCase())) {
      return { estado: 403, cuerpo: { error: 'host no permitido' } };
    }
    if (metodo === 'POST' && !String(cabeceras['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      return { estado: 415, cuerpo: { error: 'se requiere application/json' } };
    }
    // La puerta del agente exige además su clave; marcar un chat como visible es cosa del panel.
    if (agente && camino.startsWith('/agente/') && camino !== '/agente/marca') return agente({ ...peticion, ruta: camino, consulta: ruta.split('?')[1] ?? '' });
    if (metodo === 'POST' && camino === '/medios/recuperar' && recuperar) return recuperar(peticion);
    if (metodo === 'POST' && camino === '/medios/transcribir' && transcribir) return transcribir(peticion);
    if (metodo === 'GET' && camino === '/conversacion' && conversacion) return conversacion(peticion);
    if (metodo === 'GET' && camino === '/resumen/estado' && progreso) {
      const q = new URLSearchParams(ruta.split('?')[1] ?? '');
      return progreso({ chat: q.get('chat') ?? '', desde: q.get('desde') ?? '', hasta: q.get('hasta') ?? '' });
    }
    if (metodo === 'GET' && camino === '/avatar' && avatar) return avatar(new URLSearchParams(ruta.split('?')[1] ?? '').get('chat'));
    if (metodo === 'GET' && camino.startsWith('/medios/') && medios) return medios({ ...peticion, ruta: camino });
    if (metodo === 'GET' && camino.startsWith('/reportes/')) {
      const p = /^\/reportes\/([a-z0-9-]{3,60})\.(md|zip)$/.exec(camino);
      if (p && paquete) return paquete({ id: p[1], ext: p[2], tarea: new URLSearchParams(ruta.split('?')[1] ?? '').get('tarea') });
      return servirReporte({ dirReportes, id: camino.slice('/reportes/'.length), enlaces });
    }
    return panel({ ...peticion, ruta: camino, consulta: ruta.split('?')[1] ?? '' });
  };
}

// Tope del cuerpo de una petición: los webhooks traen medios en base64.
// El historial que manda WhatsApp al vincular llega en lotes de miles de mensajes (con miniaturas).
export const MAX_CUERPO = 256 * 1024 * 1024;

// El resto de las peticiones (panel y agente) manda poco: ids y textos.
export const MAX_CUERPO_PANEL = 1024 * 1024;

// Se decide con las cabeceras, antes de leer un solo byte del cuerpo: quien no está autorizado no gasta memoria.
export function crearAdmision({ secreto, hosts = [], publicos = [], access }) {
  const minusculas = (lista) => new Set(lista.map((h) => h.toLowerCase()));
  const permitidos = minusculas(hosts);
  const conAccess = minusculas(publicos);
  const rechazar = (estado, error) => ({ rechazo: { estado, cuerpo: { error } } });
  return async function admitir({ ruta, cabeceras }) {
    const host = String(cabeceras.host ?? '').toLowerCase();
    if (access && conAccess.has(host) && !await access(cabeceras)) return rechazar(403, 'sesión de Access no válida');
    if (ruta.split('?')[0] === '/webhook/evolution') {
      return igual(cabeceras.apikey, secreto) ? { maxCuerpo: MAX_CUERPO } : rechazar(401, 'no autorizado');
    }
    return permitidos.has(host) ? { maxCuerpo: MAX_CUERPO_PANEL } : rechazar(403, 'host no permitido');
  };
}

function responderJson(res, estado, objeto) {
  res.writeHead(estado, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(objeto));
}

// Imágenes y audios, con soporte de Range: Safari y el iPhone lo exigen para reproducir audio y adelantarlo.
// El tipo viene de una lista fija en medios-http.js y nosniff impide que el navegador lo reinterprete.
async function servirArchivo(req, res, { archivo }) {
  let info;
  try { info = await stat(archivo.ruta); } catch { return responderJson(res, 404, { error: 'no encontrado' }); }
  const total = info.size;
  const cabeceras = {
    'content-type': archivo.tipo,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
    'content-disposition': 'inline',
  };
  let inicio = 0;
  let fin = total - 1;
  let codigo = 200;
  if (req.headers.range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    let valido = Boolean(m) && (m[1] !== '' || m[2] !== '');
    if (valido && m[1] === '') {
      const ultimos = Number(m[2]);
      valido = ultimos > 0;
      inicio = Math.max(0, total - ultimos);
    } else if (valido) {
      inicio = Number(m[1]);
      fin = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
      valido = inicio < total && inicio <= fin;
    }
    if (!valido) {
      res.writeHead(416, { 'content-range': `bytes */${total}`, 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'rango no válido' }));
    }
    codigo = 206;
    cabeceras['content-range'] = `bytes ${inicio}-${fin}/${total}`;
  }
  cabeceras['content-length'] = String(Math.max(0, fin - inicio + 1));
  res.writeHead(codigo, cabeceras);
  if (total === 0) return res.end();
  createReadStream(archivo.ruta, { start: inicio, end: fin }).on('error', () => res.destroy()).pipe(res);
}

// Lee el cuerpo como Buffers y lo decodifica una sola vez. Devuelve null si excede el tope.
async function leerCuerpo(req, maxCuerpo) {
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > maxCuerpo) return null;
    trozos.push(trozo);
  }
  return Buffer.concat(trozos).toString('utf8');
}

export function crearServidorHttp({ manejar, admitir, maxCuerpo = MAX_CUERPO }) {
  // Se contesta sin leer el cuerpo y se cierra la conexión, para no quedarse recibiéndolo.
  const rechazar = (req, res, { estado, cuerpo }) => {
    res.setHeader('connection', 'close');
    res.on('finish', () => req.destroy());
    responderJson(res, estado, cuerpo);
  };
  // El detalle de un fallo no sale al cliente y al log va sin el mensaje, que puede llevar rutas o datos.
  const fallar = (res, err) => {
    const ref = randomUUID().slice(0, 8);
    const donde = String(err?.stack ?? '').split('\n').filter((l) => l.trim().startsWith('at ')).slice(0, 4).join('\n');
    console.error(`error interno ${ref} ${err?.code ?? err?.name ?? ''}\n${donde}`);
    if (res.headersSent) res.destroy();
    else responderJson(res, 500, { error: 'Error interno', ref });
  };
  return createServer(async (req, res) => {
    let cuerpo;
    try {
      const admision = admitir ? await admitir({ metodo: req.method, ruta: req.url, cabeceras: req.headers }) : {};
      if (admision.rechazo) return rechazar(req, res, admision.rechazo);
      const tope = Math.min(admision.maxCuerpo ?? maxCuerpo, maxCuerpo);
      const demasiado = { estado: 413, cuerpo: { error: 'cuerpo demasiado grande' } };
      if (Number(req.headers['content-length']) > tope) return rechazar(req, res, demasiado);
      cuerpo = await leerCuerpo(req, tope);
      if (cuerpo === null) return rechazar(req, res, demasiado);
    } catch (err) {
      // El cliente cortó a media subida: no hay a quién contestar.
      if (req.destroyed) return res.destroy();
      return fallar(res, err);
    }
    let json;
    try {
      json = cuerpo ? JSON.parse(cuerpo) : undefined;
    } catch {
      return responderJson(res, 400, { error: 'JSON inválido' });
    }
    try {
      const r = await manejar({
        metodo: req.method,
        ruta: req.url,
        cabeceras: req.headers,
        cuerpo: json,
      });
      if (r.descarga) {
        // Ni el tipo ni el nombre salen del cliente: el nombre ya viene saneado (solo a-z, 0-9 y guiones).
        res.writeHead(r.estado, {
          'content-type': r.descarga.tipo,
          'content-disposition': `attachment; filename="${r.descarga.nombre}"`,
          'content-length': String(r.descarga.datos.length),
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        });
        res.end(r.descarga.datos);
      } else if (r.archivo) {
        await servirArchivo(req, res, r);
      } else if (r.html !== undefined) {
        res.writeHead(r.estado, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "frame-ancestors 'self'" });
        res.end(r.html);
      } else {
        responderJson(res, r.estado, r.cuerpo);
      }
    } catch (err) {
      fallar(res, err);
    }
  });
}

// Audios: whisper.cpp en este equipo si está configurado y completo; si no, undefined y los hace Gemini.
function prepararWhisper(config, ffmpeg) {
  if (!config) return undefined;
  const whisper = buscarWhisper();
  if (whisper && ffmpeg && existsSync(config.modelo)) {
    console.log('Transcripción de audios: local con whisper.cpp (Gemini de respaldo)');
    return crearWhisperLocal({ ...config, whisper, ffmpeg });
  }
  console.error('WHISPER_MODEL está definido pero falta', !whisper ? 'whisper-cli' : !ffmpeg ? 'ffmpeg' : 'el archivo del modelo', '; los audios se transcriben con Gemini');
  return undefined;
}

// Arranque real: lee configuración del entorno y escucha en el puerto indicado.
export async function arrancar(env = process.env) {
  const cfg = leerConfig(env);
  const dir = cfg.datosDir;
  const puerto = cfg.puerto;
  // Todos los chats se guardan completos y se pueden ver: ya no hay lista de chats vigilados.
  const vigilados = new TodosLosChats();
  const almacen = new Almacen({ dir, vigilados });
  const dirReportes = join(dir, 'reportes');
  const estadoGemini = crearEstadoGemini({ avisar: avisarEnMac });
  const uso = crearUso({ archivo: join(dir, 'uso-gemini.jsonl') });
  const memoriaGrupos = crearMemoriaGrupos({ archivo: join(dir, 'nombres-grupos.json') });
  const evolution = crearClienteEvolution({ ...cfg.evolution, memoriaGrupos });
  // Listar contactos y grupos tarda ~10 s (Evolution consulta a WhatsApp): se guarda en memoria y se
  // renueva por detrás, para que el panel abra al instante.
  const listarChats = conCache(() => evolution.listarChats(), { ttlMs: 5 * 60 * 1000 });
  const ffmpeg = buscarFfmpeg();
  const transcribirLocal = prepararWhisper(cfg.whisper, ffmpeg);
  const claves = crearClaves({ archivo: join(dir, 'claves-ia.json'), entorno: cfg.clavesEntorno });
  // La clave de Gemini se lee en cada uso: si la cambias en el panel, vale al instante para audios, imágenes y resúmenes.
  const medios = { get apiKey() { return claves.actual('gemini'); }, model: cfg.geminiModel, fetchFn: estadoGemini.envolver(uso.envolver(fetch)), transcribirLocal };
  const ordenIA = crearOrden({ archivo: join(dir, 'proveedores.json') });
  const proveedores = () => Object.fromEntries(Object.entries(cfg.ia).map(([id, c]) => [id, { ...c, apiKey: claves.actual(id) }]));
  const ia = crearIA({ proveedores, orden: ordenIA.leer, fetchFn: medios.fetchFn });
  medios.ia = ia;
  // Imágenes: si Gemini no puede (o el dueño prefiere OpenRouter), se describen con su clave de OpenRouter.
  medios.openrouter = {
    get apiKey() { return claves.actual('openrouter'); },
    model: 'google/gemini-3.1-flash-lite',
    primero: async () => { const orden = await ordenIA.leer(); return orden.indexOf('openrouter') < orden.indexOf('gemini'); },
  };
  const marcas = crearMarcas({ archivo: join(dir, 'preguntar.json') });
  // Lo que el agente puede ver. Sus audios también se transcriben, igual que los de «Preguntar».
  const marcasAgente = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
  const borradores = crearBorradores({ archivo: join(dir, 'borradores.json') });
  const registroEnvios = crearRegistroEnvios({ archivo: join(dir, 'agente-enviados.json') });
  const envio = crearEnvio({ registro: registroEnvios, almacen, evolution, borradores, nombres: () => nombres(), dirStickers: join(dir, 'stickers'), pausa: crearPausa() });
  borradores.recuperar().catch((e) => console.error('borradores:', e.message));
  const paraTranscribir = { leer: async () => new Set([...await marcas.leer(), ...await marcasAgente.leer()]) };
  const ponerAlDia = crearTranscriptorDeMarcados({ almacen, marcas: paraTranscribir, transcribirLocal });
  const transcribirMarcados = () => ponerAlDia().catch((e) => console.error('transcripción de chats marcados:', e.message));
  const convertir = ffmpeg ? (origen, destino) => convertirAM4a({ origen, destino, ffmpeg }) : null;
  const nombresWhatsapp = conCache(() => evolution.mapaNombres(), { ttlMs: 5 * 60 * 1000 });
  nombresWhatsapp.precalentar();
  // Los chats de Instagram ('ig:…') traen su nombre del archivo que guarda la sincronización.
  const apodos = crearApodos({ archivo: join(dir, 'apodos.json') });
  // El chat con uno mismo: WhatsApp no le pone nombre. El número no cambia, así que se pregunta hasta saberlo.
  let numeroPropio = null;
  const propio = async () => (numeroPropio ??= await evolution.numeroPropio().catch(() => null));
  const nombreDelPropio = async () => { const n = await propio(); return n ? [[n, 'Tú (mensajes a ti)']] : []; };
  const nombres = Object.assign(async () => new Map([...(await nombresWhatsapp()), ...(await leerNombresInstagram(dir)), ...(await nombreDelPropio()), ...apodos.mapa()]), { precalentar: nombresWhatsapp.precalentar });
  const nombrePara = async (chat) => (await listarChats().catch(() => [])).find((c) => c.jid === chat)?.nombre || undefined;

  // «Guardados»: cada enlace que el dueño se manda se abre una vez y queda como ficha.
  const gemini = () => ({ apiKey: claves.actual('gemini'), model: cfg.geminiModel, fetchFn: medios.fetchFn });
  const procesarEnlace = crearProcesador({
    descargar,
    ia,
    youtube: (url) => resumirYoutube({ url, ...gemini() }),
    async video(url) {
      const temporal = await mkdtemp(join(tmpdir(), 'resumen-enlace-'));
      try {
        return await publicacionInstagram({ url, cookie: cfg.instagram?.cookie, dir: temporal, ...gemini() });
      } finally {
        await rm(temporal, { recursive: true, force: true });
      }
    },
  });
  const guardados = crearGuardados({
    archivo: join(dir, 'guardados.json'),
    leerPropios: async () => { const n = await propio(); return n ? almacen.leer({ chat: n }) : []; },
    procesar: procesarEnlace,
  });
  const revisarGuardados = () => guardados.actualizar().then(() => guardados.procesarPendientes()).catch((e) => console.error('guardados:', e.message));
  const sincronizacion = crearSincronizacion({ archivo: join(dir, 'sincronizacion.json') });
  const recuperar = crearRecuperacion({ almacen, vigilados, evolution });
  const avatares = crearAvatares({ dir, evolution });
  const enlacesDe = async (datos) => { const n = await propio(); return n ? fichasDeReporte(datos, await guardados.listar(), await almacen.formas(n)) : []; };
  const nombreDeChat = async (c) => {
    const mapa = new Map([...(await listarChats().catch(() => [])).filter((x) => x.nombre).map((x) => [x.jid, x.nombre]), ...(await nombres().catch(() => new Map()))]);
    for (const [jid, n] of apodos.mapa()) mapa.set(jid, n);
    return (await almacen.formas(c.chat)).map((f) => mapa.get(f)).find(Boolean) ?? c.nombreEnMensajes ?? 'Sin nombre';
  };
  const claveAgente = join(dir, 'clave-agente');
  const hosts = [`127.0.0.1:${puerto}`, `localhost:${puerto}`, ...cfg.panelHosts];
  // Qué pestaña de herdr responde cada chat: { "<id del chat>": "<título de la pestaña>" }.
  const asignados = async () => JSON.parse(await readFile(join(dir, 'agentes-chats.json'), 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return '{}'; }));
  const silencios = crearSilencios({ archivo: join(dir, 'silenciados.json') });
  const apiAgente = crearApiAgente({ silenciado: silencios.callado, asignados, respondeTerceros: true, almacen, marcas: marcasAgente, borradores, envio, enviados: registroEnvios, nombres, nombreDe: nombreDeChat, clave: () => leerClaveAgente(claveAgente), archivoOrdenes: join(dir, 'agente-ordenes.json'),
      describir: (mensajes) => transcribirMedios({ mensajes, almacen, evolution, medios, avanza: () => {} }) });
  const avisarAgente = crearHerdr({ bin: process.env.HERDR_BIN || join(homedir(), '.local/bin/herdr') });
  // Qué tareas de terceros se permiten en cada chat: { "<id del chat>": "<descripción>" }. Sin entrada, ninguna.
  const permisos = async () => JSON.parse(await readFile(join(dir, 'tareas-permitidas.json'), 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return '{}'; }));
  // A quién tratar de usted y sin bromas: { "<id de la persona>": "<cómo llamarla>" }.
  const trato = async () => JSON.parse(await readFile(join(dir, 'trato.json'), 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return '{}'; }));
  const responderTerceros = crearTerceros({
    trato,
    llamados: apiAgente.llamados, desbloqueos: apiAgente.desbloqueos, atendido: apiAgente.atendido, ia, envio, permisos, avisarAgente, silencios,
    async avisarDuenio({ chat, de }) {
      avisarEnMac('Alguien pidió a Gandalf algo que necesita tu visto bueno.');
      const n = await propio();
      if (n) await envio.enviar({ chat: n, texto: `Te busca ${de} en ${await nombreDeChat({ chat })}: pidió algo que necesita tu visto bueno.` });
    },
  });
  const relevar = crearRelevo({ pendientes: apiAgente.pendientes, avisarAgente, avisar: avisarEnMac, archivo: join(dir, 'relevo.json') });
  const manejar = crearRouter({
    enlaces: enlacesDe,
    agente: apiAgente,
    webhook: crearManejador({ almacen, secreto: cfg.secreto, evolution, avisar: avisarEnMac, sincronizacion, alGuardarPropio: async (chat) => { if (chat === await propio()) revisarGuardados(); } }),
    conversacion: crearConversacion({ almacen, vigilados, nombrePara, nombres, version: pkg.version, dirReportes }),
    medios: crearMedios({ almacen, convertir }),
    avatar: (jid) => avatares.obtener(jid),
    paquete: ({ id, ext, tarea }) => servirPaquete({ dirReportes, almacen, id, ext, tarea, enlaces: enlacesDe }),
    progreso: (periodo) => ({ estado: 200, cuerpo: consultarProgreso(periodo) }),
    recuperar,
    transcribir: crearTranscripcion({ almacen, vigilados, medios }),
    panel: crearPanel({
      almacen,
      nombres,
      sincronizacion,
      estadoGemini,
      uso,
      ia,
      ordenIA,
      claves,
      marcas,
      borradores,
      envio,
      marcasAgente,
      apodos,
      guardados,
      propio,
      reportes: (chats) => listarReportes({ dir: dirReportes, chats }),
      borrarReportes: (chats) => borrarReportesDe({ dir: dirReportes, chats }),
      conversaciones: crearConversaciones({ archivo: join(dir, 'conversaciones-preguntar.json') }),
      alMarcar: transcribirMarcados,
      preguntar: crearPreguntar({ almacen, marcas, ia, dirReportes, guardados, nombrePara: async (chat) => await nombrePara(chat) ?? (await nombres().catch(() => new Map())).get(chat) }),
      evolution: { listarChats, estadoConexion: () => evolution.estadoConexion() },
      // Resumen de un video de Instagram: se baja a una carpeta temporal, se resume y se borra.
      video: async (url) => {
        const temporal = await mkdtemp(join(tmpdir(), 'resumen-video-'));
        try {
          const ruta = await descargarVideo({ url, cookie: cfg.instagram?.cookie, dir: temporal });
          return await resumirVideo({ ruta, apiKey: claves.actual('gemini'), model: cfg.geminiModel, fetchFn: medios.fetchFn });
        } finally {
          await rm(temporal, { recursive: true, force: true });
        }
      },
      generar: ({ chat, nombre, desde, hasta, regenerar }) =>
        generarReporte({ chat, nombre, desde, hasta, regenerar, almacen, vigilados, medios, dirReportes, evolution, nombres, recuperar }),
    }),
    dirReportes,
    hosts,
  });

  if (cfg.panelHosts.length && !cfg.access) console.error('El panel se publica sin validar Access en el servidor: define CF_ACCESS_EQUIPO y CF_ACCESS_AUD');
  const admitir = crearAdmision({ secreto: cfg.secreto, hosts, publicos: cfg.panelHosts, access: cfg.access && crearVerificadorAccess(cfg.access) });
  const servidor = crearServidorHttp({ manejar, admitir });

  // launchd no trae /usr/local/bin en el PATH: se usa la ruta completa de docker si está ahí.
  const docker = existsSync('/usr/local/bin/docker') ? '/usr/local/bin/docker' : 'docker';
  const vigilar = crearVigilante({
    evolution,
    reiniciar: () => new Promise((listo, fallo) => execFile(docker, ['restart', 'resumen-whatsapp-evolution'], { timeout: 120000 }, (e) => (e ? fallo(e) : listo()))),
    avisar: avisarEnMac,
  });

  // Lo que se guardó aparte cuando se elegían chats a vigilar pasa al almacén de todos los chats.
  almacen.migrarBuzon().then((n) => n > 0 && console.log('buzón migrado:', n, 'mensajes'), () => console.error('no se pudo migrar el buzón'));

  if (cfg.instagram?.enVivo) {
    try {
      const cliente = crearClienteInstagram({ cookie: cfg.instagram.cookie });
      iniciarInstagram({ cliente, almacen, dir, paginasMax: cfg.instagram.paginasMax });
      console.log('instagram: lectura activada');
    } catch (e) {
      console.error('instagram: desactivado,', e.message);
    }
  }

  // La clave del agente queda creada desde el arranque para que su comando la encuentre.
  leerClaveAgente(claveAgente).catch((e) => console.error('clave del agente:', e.message));

  servidor.listen(puerto, '127.0.0.1', () => {
    console.log(`escuchando en 127.0.0.1:${puerto}`);
    evolution.marcarNoDisponible().catch(() => {});
    listarChats.precalentar();
    // Los audios nuevos de los chats marcados se transcriben solos.
    transcribirMarcados();
    setInterval(transcribirMarcados, 10 * 60 * 1000).unref();
    revisarGuardados();
    setInterval(revisarGuardados, 10 * 60 * 1000).unref();
    setInterval(() => vigilar().catch((e) => console.error('vigilante:', e.message)), 5 * 60 * 1000).unref();
    setInterval(() => relevar().catch((e) => console.error('relevo:', e.message)), 60 * 1000).unref();
    setInterval(() => responderTerceros().catch((e) => console.error('terceros:', e.message)), 20 * 1000).unref();
  });
  return servidor;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  arrancar().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
