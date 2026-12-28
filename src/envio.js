// El único camino por el que Ajolote envía mensajes. Solo lo llaman las rutas del panel, con un toque del dueño.
import { textoValido, errorDeEntrada } from './borradores.js';

const DE_WHATSAPP = /@(s\.whatsapp\.net|g\.us|lid)$/;

export function crearEnvio({ almacen, evolution, borradores, ahora = () => new Date() }) {
  // Solo a conversaciones que ya existen y no están ocultas ni eliminadas: nunca a un número cualquiera.
  async function chatExistente(chat) {
    if (typeof chat !== 'string' || !DE_WHATSAPP.test(chat)) throw errorDeEntrada('Ese chat no se puede responder');
    const formas = await almacen.formas(chat);
    const hallado = (await almacen.resumenChats()).find((c) => formas.includes(c.chat));
    if (!hallado) throw errorDeEntrada('Ese chat no está en la lista');
    if (!await almacen.confirmado(hallado.chat)) throw errorDeEntrada('Este chat se unió solo por el nombre: podrás responder cuando WhatsApp confirme que es la misma persona (con su siguiente mensaje).');
    return hallado.chat;
  }

  async function mandar(chat, texto) {
    let r;
    try {
      r = await evolution.enviarTexto(chat, texto);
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

  return {
    async enviar({ id, chat, texto, intento }) {
      const limpio = textoValido(texto);
      if (!id) {
        if (intento && intentos.has(intento)) throw Object.assign(new Error('Ese mensaje ya se mandó. Revisa la conversación.'), { conflicto: true });
        if (intento) intentos.add(intento);
        let destino;
        try {
          destino = await chatExistente(chat);
          await mandar(destino, limpio);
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
        await mandar(await chatExistente(b.chat), limpio);
      } catch (e) {
        await borradores.devolver(id);
        throw e;
      }
      await anotar(borradores.enviado(id, limpio));
      return { chat: b.chat };
    },
  };
}
