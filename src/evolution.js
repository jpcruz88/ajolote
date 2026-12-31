// Cliente mínimo de Evolution API: descarga medios, lista contactos y grupos y envía texto.
// enviarTexto solo se usa desde envio.js.
import { unirChats } from './chats.js';

export function crearClienteEvolution({ url, apiKey, instancia, fetchFn = fetch, timeoutMs = 30000, timeoutRecuperarMs = 90000, memoriaGrupos, ahora = Date.now }) {
  // Con `delay`, Evolution responde hasta que pasa la pausa: hay que sumarla a la espera.
  async function post(ruta, cuerpo) {
    const r = await fetchFn(`${url}${ruta}/${instancia}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: apiKey },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(timeoutMs + (cuerpo.delay ?? 0)),
    });
    if (!r.ok) throw new Error(`Evolution respondió ${r.status} en ${ruta}`);
    return r.json();
  }

  // Pedir la lista oficial de grupos sale caro: Evolution consulta a WhatsApp grupo por grupo y, si se repite
  // seguido, WhatsApp la frena (rate-overlimit). Se pide cada 6 h, o cada hora mientras falle.
  let grupos = null;
  let siguientePedido = 0;
  async function gruposOficiales() {
    if (ahora() < siguientePedido) return grupos;
    const HORA = 60 * 60 * 1000;
    try {
      grupos = await obtenerGrupos();
      siguientePedido = ahora() + 6 * HORA;
    } catch (e) {
      siguientePedido = ahora() + HORA;
      if (memoriaGrupos) console.error('lista de grupos no disponible:', e.message);
    }
    return grupos;
  }

  // Lista oficial de grupos vigentes y con su nombre real (subject). La lista de contactos puede traer
  // grupos que ya no existen y omitir los nuevos.
  async function obtenerGrupos() {
    const r = await fetchFn(`${url}/group/fetchAllGroups/${instancia}?getParticipants=false`, {
      method: 'GET',
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) throw new Error(`Evolution respondió ${r.status} en fetchAllGroups`);
    return r.json();
  }

  return {
    // 'open' (conectada), 'connecting' o 'close' (WhatsApp cerró la sesión: hay que escanear el QR otra vez).
    async estadoConexion() {
      const r = await fetchFn(`${url}/instance/connectionState/${instancia}`, {
        method: 'GET',
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) throw new Error(`Evolution respondió ${r.status} en connectionState`);
      return (await r.json())?.instance?.state;
    },
    async enviarTexto(chat, texto, { menciones = [], cita, demora } = {}) {
      return post('/message/sendText', { number: chat, text: texto, ...(demora ? { delay: demora } : {}), ...(menciones.length ? { mentioned: menciones } : {}), ...(cita ? { quoted: cita } : {}) });
    },
    async enviarSticker(chat, sticker, { cita, demora } = {}) {
      return post('/message/sendSticker', { number: chat, sticker, ...(demora ? { delay: demora } : {}), ...(cita ? { quoted: cita } : {}) });
    },
    async borrarMensaje(clave) {
      const r = await fetchFn(`${url}/chat/deleteMessageForEveryone/${instancia}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', apikey: apiKey },
        body: JSON.stringify(clave),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`Evolution respondió ${r.status} en deleteMessageForEveryone`);
    },
    // Una sesión conectada se anuncia como activa y WhatsApp deja de mandar notificaciones al celular
    // y a la Mac. Marcarla "no disponible" las devuelve. Se pierde en cada reconexión: hay que repetirlo.
    async marcarNoDisponible() {
      await post('/instance/setPresence', { presence: 'unavailable' });
    },
    // El número de la cuenta vinculada (el chat consigo mismo); null si Evolution aún no lo sabe.
    async numeroPropio() {
      const r = await fetchFn(`${url}/instance/fetchInstances`, { method: 'GET', headers: { apikey: apiKey }, signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`Evolution respondió ${r.status} en fetchInstances`);
      return (await r.json()).find((i) => i?.name === instancia)?.ownerJid ?? null;
    },
    // `chat` solo cumple la firma; el endpoint no lo necesita (R4).
    async descargarMedia(mediaId, chat) { // eslint-disable-line no-unused-vars
      const d = await post('/chat/getBase64FromMediaMessage', {
        message: { key: { id: mediaId } },
        convertToMp4: false,
      });
      return { buffer: Buffer.from(d.base64, 'base64'), mimetype: d.mimetype };
    },
    // Pide un archivo de un mensaje que Evolution no tiene guardado: se le manda el mensaje completo (con los
    // datos de descarga) y, si WhatsApp ya lo borró de sus servidores, él le pide al teléfono que lo vuelva a subir.
    // Puede tardar, por eso tiene su propio plazo.
    async recuperarMedia({ chat, id, propio, autor, tipo, medio }) {
      const key = { id, remoteJid: chat, fromMe: propio === true, ...(autor && propio !== true ? { participant: autor } : {}) };
      const contenido = { [tipo === 'audio' ? 'audioMessage' : 'imageMessage']: medio };
      const r = await fetchFn(`${url}/chat/getBase64FromMediaMessage/${instancia}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: apiKey },
        body: JSON.stringify({ message: { key, message: contenido }, convertToMp4: false }),
        signal: AbortSignal.timeout(timeoutRecuperarMs),
      });
      if (!r.ok) {
        const detalle = String(await Promise.resolve(r.text?.()).catch(() => '') ?? '').slice(0, 300);
        throw new Error(`Evolution respondió ${r.status}: ${detalle}`);
      }
      const d = await r.json();
      if (!d?.base64) throw new Error('Evolution no devolvió el archivo');
      return { buffer: Buffer.from(d.base64, 'base64'), mimetype: d.mimetype };
    },
    // Dirección temporal de la foto de perfil de una persona o grupo; null si no tiene o la ocultó.
    async urlFotoPerfil(jid) {
      const d = await post('/chat/fetchProfilePictureUrl', { number: jid });
      return typeof d?.profilePictureUrl === 'string' && d.profilePictureUrl !== '' ? d.profilePictureUrl : null;
    },
    // jid -> nombre de todos los contactos (número y @lid). Sirve para poner nombre a quien el historial
    // trae solo con su número interno.
    async mapaNombres() {
      const contactos = await post('/chat/findContacts', { where: {} });
      const mapa = new Map();
      for (const c of contactos) {
        if (c?.remoteJid && typeof c.pushName === 'string' && c.pushName.trim() !== '') mapa.set(c.remoteJid, c.pushName);
      }
      return mapa;
    },
    // Con el historial apagado Evolution no guarda chats (findChats viene vacío): los contactos
    // son la fuente real. Se unen ambas listas; se quitan bots y difusiones y se marcan los grupos.
    async listarChats() {
      const [chats, contactos, oficiales] = await Promise.all([
        post('/chat/findChats', {}),
        post('/chat/findContacts', { where: {} }),
        // si nunca ha llegado, se usan los grupos de la lista de contactos y los nombres recordados
        gruposOficiales(),
      ]);
      const gruposVigentes = Array.isArray(oficiales) ? oficiales : null;
      const recordados = (await memoriaGrupos?.(gruposVigentes ?? [])) ?? [];
      return unirChats({ chats, contactos, gruposVigentes, recordados });
    },
  };
}
