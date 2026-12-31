// El único camino por el que Gandalf envía mensajes. Lo llaman el panel y el agente del dueño (chats visibles).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { textoValido, errorDeEntrada } from './borradores.js';
import { participantes, etiquetar } from './nombres.js';

const DE_WHATSAPP = /@(s\.whatsapp\.net|g\.us|lid)$/;

// Lo que manda Gandalf sale como mensaje del dueño. Se anota su texto (antes de enviarlo, para no llegar
// tarde al webhook) y así se distingue de lo que el dueño escribe. De antes de existir el registro no se sabe.
export function crearRegistroEnvios({ archivo, ahora = Date.now }) {
  let cola = Promise.resolve();
  const usar = (hacer) => {
    const turno = cola.then(async () => {
      const d = JSON.parse(await readFile(archivo, 'utf8').catch((e) => { if (e.code !== 'ENOENT') throw e; return 'null'; }))
        ?? { desde: new Date(ahora()).toISOString(), textos: {} };
      const resultado = hacer(d);
      const limite = new Date(ahora() - 24 * 60 * 60 * 1000).toISOString();
      d.textos = Object.fromEntries(Object.entries(d.textos).filter(([, fecha]) => fecha >= limite));
      await writeFile(archivo, JSON.stringify(d), { mode: 0o600 });
      return resultado;
    });
    cola = turno.catch(() => {});
    return turno;
  };
  const llave = (chat, texto) => `${chat} ${String(texto ?? '').trim()}`;
  return {
    anotar: (chat, texto) => usar((d) => { d.textos[llave(chat, texto)] = new Date(ahora()).toISOString(); }),
    noEsDelAgente: (chat, m) => usar((d) => m.fecha > d.desde && !d.textos[llave(chat, m.texto)]),
  };
}

// Lo que un agente nunca debe mandar, lo pida quien lo pida: un mensaje de un tercero podría convencerlo.
// No entiende el contenido: solo detiene lo que tiene forma de credencial o ruta de la computadora.
const SECRETOS = [
  ['una clave de API', /\b(sk-[\w-]{20,}|AIza[\w-]{30,}|AKIA[0-9A-Z]{16}|gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abp]-[\w-]{10,})/],
  ['una clave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['un token', /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}|\b[0-9a-f]{64}\b/i],
  ['una contraseña', /(password|contraseña|passwd|secret|token|api[_-]?key)[\w ]{0,8}[:=]\s*\S{6,}/i],
  ['una contraseña', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ['una ruta de la computadora', /(\/Users\/|\/Volumes\/|~\/\.|(^|[\s/])\.env\b)/],
];
export const secretoEn = (texto) => SECRETOS.find(([, forma]) => forma.test(texto ?? ''))?.[0] ?? null;

// Un número que contesta al instante y en ráfaga parece un robot, y WhatsApp suspende por eso. La pausa
// (que se ve como «escribiendo…») crece con lo que se manda y no es siempre igual.
export function crearPausa({ azar = Math.random } = {}) {
  return (texto) => Math.min(60000, Math.round(6000 + 180 * texto.length + 6000 * azar()));
}

export function crearEnvio({ almacen, evolution, borradores, nombres = async () => new Map(), ahora = () => new Date(), dirStickers, registro, pausa }) {
  // Lo del agente sale de uno en uno: dos pestañas a la vez no hacen una ráfaga.
  let cola = Promise.resolve();
  function conPausa(texto, hacer) {
    if (!pausa) return hacer();
    const turno = cola.then(() => hacer(pausa(texto)));
    cola = turno.catch(() => {});
    return turno;
  }

  // Solo a conversaciones que ya existen y no están ocultas ni eliminadas: nunca a un número cualquiera.
  async function chatExistente(chat) {
    if (typeof chat !== 'string' || !DE_WHATSAPP.test(chat)) throw errorDeEntrada('Ese chat no se puede responder');
    const formas = await almacen.formas(chat);
    const hallado = (await almacen.resumenChats()).find((c) => formas.includes(c.chat));
    if (!hallado) throw errorDeEntrada('Ese chat no está en la lista');
    if (!await almacen.confirmado(hallado.chat)) throw errorDeEntrada('Este chat se unió solo por el nombre: podrás responder cuando WhatsApp confirme que es la misma persona (con su siguiente mensaje).');
    return hallado.chat;
  }

  // Traduce las etiquetas «@Nombre» y arma la cita del mensaje al que se responde.
  async function preparar(chat, texto, responde, estricto) {
    const grupo = chat.endsWith('@g.us');
    const mensajes = grupo || responde ? await almacen.leer({ chat }) : [];
    const extra = {};
    if (responde) {
      const m = mensajes.find((x) => x.id === responde);
      if (!m) throw errorDeEntrada('El mensaje al que respondes no está en este chat');
      extra.cita = {
        key: { id: m.id, remoteJid: chat, fromMe: m.propio === true, ...(grupo && !m.propio && m.autor ? { participant: m.autor } : {}) },
        message: { conversation: m.texto || (m.tipo === 'audio' ? 'Audio' : 'Imagen') },
      };
    }
    if (!grupo) return { texto, extra };
    const personas = participantes(mensajes, await nombres().catch(() => new Map()));
    const e = etiquetar(texto, personas);
    if (estricto && e.desconocidas.length) throw errorDeEntrada(`No sé a quién etiquetar con ${e.desconocidas.join(', ')}. Del grupo puedes etiquetar a: ${personas.map((p) => p.nombre).join(', ') || 'nadie todavía'}`);
    if (e.menciones.length) extra.menciones = e.menciones;
    return { texto: e.texto, extra };
  }

  // Los stickers son los .webp de la carpeta; se piden por su nombre, nunca por ruta.
  const stickers = async () => (await readdir(dirStickers).catch(() => []))
    .filter((f) => /^[a-z0-9-]+\.webp$/.test(f)).map((f) => f.slice(0, -5)).sort();

  async function mandar(chat, original, responde, estricto) {
    const secreto = estricto && secretoEn(original);
    if (secreto) throw errorDeEntrada(`No se envió: el mensaje lleva ${secreto}. Quítalo; si el usuario quiere mandarlo, que lo haga él desde el panel.`);
    const { texto, extra } = await preparar(chat, original, responde, estricto);
    const salir = (demora) => entregar(chat, texto, () => evolution.enviarTexto(chat, texto, demora ? { ...extra, demora } : extra));
    // Solo lo del agente (estricto): lo que el dueño escribe o aprueba en el panel sale al momento.
    await (estricto ? conPausa(texto, salir) : salir());
  }

  async function entregar(chat, texto, hacer) {
    await registro?.anotar(chat, texto);
    let r;
    try {
      r = await hacer();
    } catch (e) {
      throw Object.assign(new Error(`No se pudo confirmar el envío: ${e.message}. Revisa en WhatsApp antes de reintentar.`), { envio: true });
    }
    // Ya salió: si algo de aquí falla no se informa como envío fallido, para no provocar un segundo envío.
    try {
      const segundos = Number(r?.messageTimestamp);
      const grupo = chat.endsWith('@g.us');
      await almacen.guardar({
        id: r?.key?.id ?? `local-${ahora().getTime()}`, chat, fecha: (segundos ? new Date(segundos * 1000) : ahora()).toISOString(),
        nombre: '', propio: true, tipo: 'texto', texto, mediaId: null, mimetype: null, ...(grupo ? { esGrupo: true, autor: null } : {}),
      });
      // Enviar deja la sesión como activa y el teléfono dejaría de notificar.
      await evolution.marcarNoDisponible?.();
    } catch (e) {
      console.error('envío hecho, pero no se pudo anotar:', e.message);
    }
  }

  // Lo que ya salió no se deshace: si anotarlo falla, no se informa como envío fallido.
  const anotar = (hecho) => hecho.catch((e) => console.error('envío hecho, pero no se pudo anotar el borrador:', e.message));
  // Respuestas a mano ya mandadas: si la página repite una (se cortó la red), no vuelve a salir.
  const intentos = new Set();

  // Los que no se usaron hace poco en el chat: así se usa todo el repertorio y no siempre los mismos.
  async function stickersLibres(chat) {
    const hay = await stickers();
    const recientes = (await almacen.leer({ chat })).flatMap((m) => (m.propio && m.texto?.match(/^\(sticker: (.+)\)$/)?.[1]) || []);
    const usados = new Set(recientes.slice(-Math.min(20, Math.floor(hay.length / 2)) || recientes.length));
    return hay.filter((n) => !usados.has(n));
  }

  return {
    stickers,
    stickersLibres,
    async enviarSticker({ chat, nombre, responde, repetir = false }) {
      const destino = await chatExistente(chat);
      const hay = await stickers();
      if (!hay.includes(nombre)) throw errorDeEntrada(`No hay un sticker con ese nombre. Disponibles: ${hay.join(', ') || 'ninguno'}`);
      const libres = await stickersLibres(destino);
      if (!repetir && !libres.includes(nombre)) throw errorDeEntrada(`Ese sticker ya se usó hace poco en este chat. Elige otro: ${libres.join(', ')}`);
      const { extra } = await preparar(destino, '', responde);
      const datos = (await readFile(join(dirStickers, `${nombre}.webp`))).toString('base64');
      await conPausa('', (demora) => entregar(destino, `(sticker: ${nombre})`, () => evolution.enviarSticker(destino, datos, demora ? { ...extra, demora } : extra)));
    },
    // Borra para todos un mensaje propio. Si WhatsApp no lo acepta, se conserva.
    async borrar({ chat, id }) {
      const destino = await chatExistente(chat);
      const m = (await almacen.leer({ chat: destino })).find((x) => x.id === id);
      if (!m?.propio) throw errorDeEntrada('Solo se puede borrar un mensaje tuyo de este chat');
      try {
        await evolution.borrarMensaje({ id: m.id, remoteJid: destino, fromMe: true });
      } catch (e) {
        throw Object.assign(new Error(`No se pudo borrar: ${e.message}`), { envio: true });
      }
      await almacen.quitarMensaje({ chat: destino, id: m.id });
    },
    async enviar({ id, chat, texto, intento, responde, estricto = false }) {
      const limpio = textoValido(texto);
      if (!id) {
        if (intento && intentos.has(intento)) throw Object.assign(new Error('Ese mensaje ya se mandó. Revisa la conversación.'), { conflicto: true });
        if (intento) intentos.add(intento);
        let destino;
        try {
          destino = await chatExistente(chat);
          await mandar(destino, limpio, responde, estricto);
        } catch (e) {
          intentos.delete(intento);
          throw e;
        }
        await anotar(borradores.descartarDe(await almacen.formas(destino)));
        return { chat: destino };
      }
      const b = await borradores.tomar(id);
      if (!b) throw Object.assign(new Error('Ese borrador ya se envió, se descartó o cambió. Recarga la página.'), { conflicto: true });
      try {
        await mandar(await chatExistente(b.chat), limpio, b.responde);
      } catch (e) {
        await borradores.devolver(id);
        throw e;
      }
      await anotar(borradores.enviado(id, limpio));
      return { chat: b.chat };
    },
  };
}
