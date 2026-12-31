// La puerta del agente de IA: en los chats que el dueño marcó «Visible para el agente» lee, deja borradores
// y envía. Todo envío pasa por envio.js.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { formatoLocal } from './fechas.js';
import { conNombres, participantes } from './nombres.js';

const MAX_RESULTADOS = 40;
const MAX_EJEMPLOS = 30;
const MAX_IMAGENES = 30; // por lectura: cada descripción es una llamada a la IA
const REINTENTO_MS = 10 * 60 * 1000;
// Una orden del dueño es un mensaje suyo que EMPIEZA así (a mitad de frase no cuenta) y que no es un reenvío.
const ORDEN = /^\s*@gandalf(?![\p{L}\p{N}_])[\s,:;.-]*/iu;
// Por audio no se puede decir «@»: la transcripción debe empezar con el nombre, admitiendo un saludo antes.
// El nombre se acepta como lo suele escribir la transcripción (Gandalf, Gandal, Gandalv, Gan Dalf).
const ORDEN_VOZ = /^[^\p{L}]*(?:(?:oye|oiga|hey|hola|ok|okey|bueno|a ver)(?![\p{L}])[^\p{L}]*)*g[aá]n[\s-]?d[h]?[aá]l(?:ph|f|v)?e?(?![\p{L}\p{N}_])[\s,:;.!¡-]*/iu;
// Por texto vale con o sin «@»: basta que el mensaje empiece llamándolo.
const esOrden = (texto) => ORDEN.test(texto) || ORDEN_VOZ.test(texto);
// El nombre en cualquier parte del mensaje, sin contar direcciones ni palabras que lo contengan.
const MENCION = /(?<![\p{L}\p{N}_./-])@?gandalf(?![\p{L}\p{N}_]|[./-][\p{L}\p{N}])/iu;
const VIGENCIA_ORDEN_MS = 12 * 60 * 60 * 1000;
const VIGENCIA_LLAMADO_MS = 15 * 60 * 1000;
const SEGUIMIENTO_MS = 5 * 60 * 1000;
const PIDE_DESBLOQUEO = /\bdesbloqu(ea|ear|éalo|ealo|éala|eala|een|éen)\b/i;
// Un chat está «seguido» si alguien lo consultó hace menos de esto: cubre lo que tarda en atender y volver a esperar.
const SEGUIDO_MS = 3 * 60 * 1000;
// Tras reiniciar no se sabe quién sigue qué: primero cada quien recibe solo lo de su chat.
const ARRANQUE_MS = 60 * 1000;

export async function leerClaveAgente(archivo) {
  await mkdir(dirname(archivo), { recursive: true });
  const actual = (await readFile(archivo, 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return ''; })).trim();
  if (/^[0-9a-f]{64}$/.test(actual)) return actual;
  // No existe o quedó a medias: se escribe aparte y se pone de una vez.
  const nueva = randomBytes(32).toString('hex');
  await writeFile(`${archivo}.tmp`, nueva, { mode: 0o600 });
  await rename(`${archivo}.tmp`, archivo);
  return nueva;
}

function igual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Los nombres salen de Evolution, que mientras reconecta puede tardar minutos: pasado el límite se sigue sin ellos.
function aTiempo(promesa, ms, respaldo) {
  let reloj;
  const limite = new Promise((resolver) => { reloj = setTimeout(resolver, ms, respaldo); });
  return Promise.race([promesa.catch(() => respaldo), limite]).finally(() => clearTimeout(reloj));
}

export function crearApiAgente({ almacen, marcas, borradores, envio, nombres = async () => new Map(), nombreDe, clave, describir, ahora = Date.now, archivoOrdenes, enviados, esperaNombresMs = 4000, asignados = async () => ({}), respondeTerceros = false, silenciado = async () => false }) {
  const nombreDeChat = (c) => aTiempo(nombreDe(c), esperaNombresMs, c.nombreEnMensajes ?? 'Sin nombre');
  let cola = Promise.resolve();
  const seguidos = new Map(); // chat -> última consulta de quien lo sigue
  const arranque = ahora();

  // La orden que hay en un mensaje propio, o null. El audio aún sin transcribir se transcribe aquí, para no
  // esperar a la ronda de cada diez minutos.
  async function textoOrden(m, chat) {
    if (m.tipo !== 'audio') {
      const texto = m.texto ?? '';
      if (esOrden(texto)) return texto.replace(ORDEN.test(texto) ? ORDEN : ORDEN_VOZ, '');
      // A mitad del mensaje solo cuenta si consta que lo escribió el dueño y no el agente.
      const mencion = (m.tipo === 'texto' || m.tipo === 'imagen') && MENCION.test(texto);
      return mencion && await enviados?.noEsDelAgente(chat, m) ? texto : null;
    }
    let dicho = await descripcion(m);
    if (!dicho && describir && ahora() - (fallidas.get(m.mediaId) ?? -Infinity) >= REINTENTO_MS) {
      await describir([{ ...m }]);
      dicho = await descripcion(m);
      if (!dicho) fallidas.set(m.mediaId, ahora());
    }
    return ORDEN_VOZ.test(dicho ?? '') ? dicho.replace(ORDEN_VOZ, '') : null;
  }

  // Cada orden se entrega una sola vez (se anota antes de darla): repetirla podría mandar dos mensajes.
  // Otra persona que llama a Gandalf: se le contesta, pero no manda como el dueño (va marcado).
  async function llamadoAjeno(m, chat) {
    const nombra = (m.tipo === 'texto' || m.tipo === 'imagen') && MENCION.test(m.texto ?? '');
    return nombra && await enviados?.noEsDelAgente(chat, m) ? m.texto : null;
  }

  const leerEntregadas = async () => JSON.parse(await readFile(archivoOrdenes, 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return '{}'; }));
  const seguido = (chat) => ahora() - (seguidos.get(chat) ?? -Infinity) < SEGUIDO_MS;

  async function entregarOrdenes(mio) {
    const repartiendo = ahora() - arranque >= ARRANQUE_MS;
    const entregadas = await leerEntregadas();
    const desde = new Date(ahora() - VIGENCIA_ORDEN_MS).toISOString();
    const ordenes = [];
    for (const c of await visibles()) {
      // Lo de un chat seguido es de quien lo sigue; lo demás, de quien esté escuchando.
      if (c.chat !== mio && (!repartiendo || seguido(c.chat))) continue;
      for (const m of await almacen.leer({ chat: c.chat })) {
        if (m.reenviado || m.fecha < desde || entregadas[`${c.chat} ${m.id}`]) continue;
        const orden = m.propio ? await textoOrden(m, c.chat) : respondeTerceros ? null : await llamadoAjeno(m, c.chat);
        if (orden === null) continue;
        entregadas[`${c.chat} ${m.id}`] = m.fecha;
        ordenes.push({ chat: c.chat, nombre: await nombreDeChat(c), grupo: c.esGrupo, id: m.id, fecha: formatoLocal(m.fecha), orden, ...(m.propio ? {} : { tercero: true, de: String(m.nombre ?? '').trim() || 'Alguien' }) });
      }
    }
    if (ordenes.length > 0) {
      const vigentes = Object.fromEntries(Object.entries(entregadas).filter(([, fecha]) => fecha >= desde));
      await writeFile(`${archivoOrdenes}.tmp`, JSON.stringify(vigentes));
      await rename(`${archivoOrdenes}.tmp`, archivoOrdenes);
    }
    return { estado: 200, cuerpo: { ordenes } };
  }

  // Una consulta a la vez: dos agentes escuchando no reciben la misma orden.
  async function ordenes({ cuerpo }) {
    const mio = (await visible(typeof cuerpo?.chat === 'string' ? cuerpo.chat : ''))?.chat;
    if (mio) seguidos.set(mio, ahora());
    const turno = cola.then(() => entregarOrdenes(mio));
    cola = turno.catch(() => {});
    return turno;
  }

  const comoOrden = { estado: 400, cuerpo: { error: 'Un mensaje tuyo no puede empezar con @Gandalf: se tomaría como orden del dueño' } };
  const fallidas = new Map(); // mediaId -> cuándo falló, para no insistir en cada lectura
  const descripcion = (m) => almacen.leerTranscripcion({ mediaId: m.mediaId, mimetype: m.mimetype });

  // Describe las imágenes que aún no tienen texto, las más recientes primero.
  async function describirImagenes(mensajes) {
    if (!describir) return;
    const faltan = [];
    for (const m of [...mensajes].reverse()) {
      if (faltan.length >= MAX_IMAGENES) break;
      if (m.tipo !== 'imagen' || ahora() - (fallidas.get(m.mediaId) ?? -Infinity) < REINTENTO_MS) continue;
      if (!await descripcion(m)) faltan.push(m);
    }
    if (faltan.length === 0) return;
    await describir(faltan.map((m) => ({ ...m })));
    for (const m of faltan) if (!await descripcion(m)) fallidas.set(m.mediaId, ahora());
  }
  // Visible = marcado y todavía en la lista (ni oculto ni eliminado).
  async function visibles() {
    const marcados = await marcas.leer();
    const salida = [];
    for (const c of await almacen.resumenChats()) {
      if ((await almacen.formas(c.chat)).some((f) => marcados.has(f)) && await almacen.confirmado(c.chat)) salida.push(c);
    }
    return salida;
  }

  async function visible(chat) {
    if (!chat) return null;
    const formas = await almacen.formas(chat);
    return (await visibles()).find((c) => formas.includes(c.chat)) ?? null;
  }

  // Lo que el agente necesita de un mensaje y nada más (el id sirve para responder citándolo).
  const mapaNombres = () => aTiempo(nombres(), esperaNombresMs, new Map());
  const leer = async (chat, mapa) => conNombres(await almacen.leer({ chat }), mapa);
  async function compacto(m) {
    const leido = m.tipo === 'texto' ? null : await descripcion(m);
    const dicho = leido && m.tipo === 'imagen' ? `descripción de la imagen: ${leido}` : leido;
    return {
      id: m.id,
      fecha: formatoLocal(m.fecha),
      quien: m.propio ? 'Yo' : (String(m.nombre ?? '').trim() || 'Alguien'),
      tipo: m.tipo,
      texto: [m.texto, dicho].filter(Boolean).join(' | '),
    };
  }

  const noVisible = { estado: 404, cuerpo: { error: 'Ese chat no está visible para el agente' } };

  // La pestaña de herdr responsable de un chat, si tiene una.
  async function responsable(chat, mapa) {
    return (await almacen.formas(chat)).map((f) => mapa[f]).find(Boolean);
  }

  // Chats asignados cuyo último mensaje espera respuesta: de otra persona, o una orden que nadie recogió.
  async function pendientes() {
    const mapa = await asignados();
    const entregadas = await leerEntregadas();
    const salida = [];
    for (const c of await visibles()) {
      const agente = await responsable(c.chat, mapa);
      const m = agente && (await almacen.leer({ chat: c.chat })).at(-1);
      if (!m || (m.propio && (entregadas[`${c.chat} ${m.id}`] || await textoOrden(m, c.chat) === null))) continue;
      if (!m.propio && await silenciado(m.autor ?? c.chat)) continue;
      salida.push({ chat: c.chat, agente, id: m.id, fecha: m.fecha, seguido: seguido(c.chat) });
    }
    return salida;
  }

  // Llamados de otras personas que aún no se contestan. Solo los recientes: lo viejo no se contesta solo.
  async function llamados() {
    const mapa = await asignados();
    const nombresDe = await mapaNombres();
    const entregadas = await leerEntregadas();
    const desde = new Date(ahora() - VIGENCIA_LLAMADO_MS).toISOString();
    const salida = [];
    for (const c of await visibles()) {
      const mensajes = await leer(c.chat, nombresDe);
      for (const m of mensajes) {
        if (m.propio || m.reenviado || m.fecha < desde || entregadas[`${c.chat} ${m.id}`]) continue;
        // Quien ya platica con Gandalf no tiene que volver a nombrarlo.
        const sigue = (m.tipo === 'texto' || m.tipo === 'imagen') && mensajes.some((x) => !x.propio && x.autor === m.autor && x.fecha < m.fecha && entregadas[`${c.chat} ${x.id}`] && Date.parse(m.fecha) - Date.parse(x.fecha) <= SEGUIMIENTO_MS);
        if (!sigue && await llamadoAjeno(m, c.chat) === null) continue;
        const historial = await Promise.all(mensajes.slice(-15).map(async (x) => { const { quien, texto, fecha } = await compacto(x); return { quien, texto, fecha }; }));
        salida.push({ chat: c.chat, id: m.id, autor: m.autor ?? c.chat, sigue, de: String(m.nombre ?? '').trim() || 'Alguien', texto: m.texto, agente: await responsable(c.chat, mapa), historial });
      }
    }
    return salida;
  }

  // Pedidos del dueño para desbloquear a alguien. Solo cuentan sus mensajes, nunca los de otros ni los del agente.
  async function desbloqueos() {
    const nombresDe = await mapaNombres();
    const entregadas = await leerEntregadas();
    const desde = new Date(ahora() - VIGENCIA_LLAMADO_MS).toISOString();
    const pedidos = [];
    const nombres = new Map(); // persona -> cómo se llama en los chats
    for (const c of await visibles()) {
      for (const m of await leer(c.chat, nombresDe)) {
        if (!m.propio) {
          if (m.autor && m.nombre) nombres.set(m.autor, String(m.nombre));
          continue;
        }
        if (m.reenviado || m.fecha < desde || entregadas[`desbloqueo ${c.chat} ${m.id}`]) continue;
        const texto = await textoOrden(m, c.chat);
        if (texto === null || !PIDE_DESBLOQUEO.test(m.texto ?? texto) || !(await enviados?.noEsDelAgente(c.chat, m))) continue;
        pedidos.push({ chat: c.chat, id: m.id, texto });
      }
    }
    return { pedidos, nombres };
  }

  // Comparte registro y turno con las órdenes, para que nada se entregue dos veces.
  function atendido(chat, id) {
    const turno = cola.then(async () => {
      const entregadas = await leerEntregadas();
      entregadas[`${chat} ${id}`] = new Date(ahora()).toISOString();
      await writeFile(`${archivoOrdenes}.tmp`, JSON.stringify(entregadas));
      await rename(`${archivoOrdenes}.tmp`, archivoOrdenes);
    });
    cola = turno.catch(() => {});
    return turno;
  }

  async function chats() {
    const mapa = await asignados();
    const salida = await Promise.all((await visibles()).map(async (c) => {
      const ultimo = (await almacen.leer({ chat: c.chat })).at(-1);
      return { chat: c.chat, nombre: await nombreDeChat(c), grupo: c.esGrupo, total: c.total, ultimo: formatoLocal(c.ultimo), pendiente: ultimo?.propio !== true, borrador: Boolean(await borradores.porChat(await almacen.formas(c.chat))), agente: await responsable(c.chat, mapa) };
    }));
    return { estado: 200, cuerpo: { chats: salida } };
  }

  async function chat({ q }) {
    const c = await visible(q.get('chat'));
    if (!c) return noVisible;
    const n = Math.min(Math.max(Number(q.get('n')) || 50, 1), 300);
    const mapa = await mapaNombres();
    const todos = await almacen.leer({ chat: c.chat });
    await describirImagenes(todos.slice(-n));
    const mensajes = await Promise.all(conNombres(todos.slice(-n), mapa).map(compacto));
    const grupo = c.esGrupo ? { participantes: participantes(todos, mapa).map((p) => p.nombre) } : {};
    return { estado: 200, cuerpo: { chat: c.chat, nombre: await nombreDeChat(c), ...grupo, mensajes } };
  }

  async function imagen({ q }) {
    const c = await visible(q.get('chat'));
    if (!c) return noVisible;
    const m = (await almacen.leer({ chat: c.chat })).find((x) => x.id === q.get('mensaje') && (x.tipo === 'imagen' || x.tipo === 'documento'));
    const hallado = m && await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
    if (!hallado) return { estado: 404, cuerpo: { error: 'No hay una imagen ni un documento guardado en ese mensaje; si es antigua, pulsa «Cargar imagen» en el panel' } };
    await describirImagenes([m]);
    return { estado: 200, cuerpo: { mimetype: hallado.mimetype, datos: (await readFile(hallado.ruta)).toString('base64'), descripcion: await descripcion(m), ...(m.archivoNombre ? { nombre: m.archivoNombre } : {}) } };
  }

  async function buscar({ q }) {
    const buscado = sinAcentos(q.get('q')).trim();
    if (!buscado) return { estado: 400, cuerpo: { error: 'q requerido' } };
    const resultados = [];
    const mapa = await mapaNombres();
    for (const c of await visibles()) {
      const nombre = await nombreDeChat(c);
      for (const m of await leer(c.chat, mapa)) {
        const corto = await compacto(m);
        if (sinAcentos(corto.texto).includes(buscado)) resultados.push({ chat: c.chat, nombre, iso: m.fecha, ...corto });
      }
    }
    resultados.sort((a, b) => (a.iso < b.iso ? 1 : -1));
    return { estado: 200, cuerpo: { resultados: resultados.slice(0, MAX_RESULTADOS).map(({ iso: _iso, ...r }) => r) } };
  }

  async function estilo({ q }) {
    const c = await visible(q.get('chat'));
    if (!c) return noVisible;
    const mensajes = await leer(c.chat, await mapaNombres());
    const ejemplos = [];
    for (let i = mensajes.length - 1; i >= 0 && ejemplos.length < MAX_EJEMPLOS; i--) {
      if (!mensajes[i].propio || !mensajes[i].texto) continue;
      const antes = mensajes.slice(0, i).findLast((m) => !m.propio);
      ejemplos.unshift({ antes: antes ? (await compacto(antes)).texto : '', respuesta: mensajes[i].texto });
    }
    return { estado: 200, cuerpo: { ejemplos, correcciones: await borradores.correcciones(await almacen.formas(c.chat)) } };
  }

  async function borrador({ cuerpo }) {
    const c = await visible(typeof cuerpo?.chat === 'string' ? cuerpo.chat : '');
    if (!c) return noVisible;
    if (esOrden(cuerpo.texto ?? '')) return comoOrden;
    try {
      const b = await borradores.proponer({ chat: c.chat, formas: await almacen.formas(c.chat), texto: cuerpo.texto, motivo: cuerpo.motivo, responde: cuerpo.responde });
      return { estado: 200, cuerpo: { id: b.id, nota: 'Queda en el panel, en «Borradores», hasta que el dueño lo apruebe.' } };
    } catch (e) {
      if (e.entrada) return { estado: 400, cuerpo: { error: e.message } };
      throw e;
    }
  }

  // Enviar y borrar: solo en chats visibles, con los errores de envio.js como respuesta.
  const enWhatsapp = (hacer, hecho) => async ({ cuerpo }) => {
    const c = await visible(typeof cuerpo?.chat === 'string' ? cuerpo.chat : '');
    if (!c) return noVisible;
    if (esOrden(cuerpo.texto ?? '')) return comoOrden;
    try {
      await hacer(c.chat, cuerpo);
      return { estado: 200, cuerpo: hecho };
    } catch (e) {
      const estado = e.entrada ? 400 : e.conflicto ? 409 : e.envio ? 502 : null;
      if (!estado) throw e;
      return { estado, cuerpo: { error: e.message } };
    }
  };
  const enviar = enWhatsapp((chat, { texto, responde }) => envio.enviar({ chat, texto, responde, estricto: true }), { enviado: true });
  const borrar = enWhatsapp((chat, { mensaje }) => envio.borrar({ chat, id: mensaje }), { borrado: true });

  const sticker = enWhatsapp((chat, { sticker: nombre, responde }) => envio.enviarSticker({ chat, nombre, responde }), { enviado: true });
  const stickers = async () => ({ estado: 200, cuerpo: { stickers: await envio.stickers() } });

  const rutas = { 'POST /agente/sticker': sticker, 'GET /agente/stickers': stickers, 'POST /agente/enviar': enviar, 'POST /agente/borrar': borrar, 'GET /agente/chats': chats, 'GET /agente/chat': chat, 'GET /agente/buscar': buscar, 'GET /agente/estilo': estilo, 'GET /agente/imagen': imagen, 'POST /agente/ordenes': ordenes, 'POST /agente/borrador': borrador };

  async function manejar({ metodo, ruta, consulta = '', cuerpo, cabeceras = {} }) {
    const esperada = await clave();
    if (!esperada || !igual(cabeceras['x-clave-agente'], esperada)) return { estado: 401, cuerpo: { error: 'no autorizado' } };
    const atender = rutas[`${metodo} ${ruta.split('?')[0]}`];
    return atender ? atender({ q: new URLSearchParams(consulta || ruta.split('?')[1] || ''), cuerpo }) : { estado: 404, cuerpo: { error: 'no encontrado' } };
  }
  return Object.assign(manejar, { pendientes, llamados, desbloqueos, atendido });
}
