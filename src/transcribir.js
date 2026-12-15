// Transcribe a petición un audio ya guardado de la conversación (botón "Transcribir"). El resultado queda
// en caché junto al archivo (<archivo>.txt), así que cada audio se manda a Gemini una sola vez.
import { procesarMedio } from './medios.js';

export function crearTranscripcion({ almacen, vigilados, medios }) {
  const enCurso = new Map(); // el mismo audio pedido dos veces a la vez: una sola consulta

  async function ejecutar(m, hallado) {
    try {
      const texto = await procesarMedio({ tipo: 'audio', ruta: hallado.ruta, mimetype: hallado.mimetype, ...medios });
      return { estado: 200, cuerpo: { texto: texto.trim() } };
    } catch (e) {
      console.error('transcripción fallida', m.mediaId, String(e.cause?.message ?? e.message).slice(0, 200));
      return { estado: 502, cuerpo: { error: 'No se pudo transcribir el audio. Inténtalo de nuevo en un momento.' } };
    }
  }

  return async function transcribir({ cuerpo }) {
    const { chat, id } = cuerpo ?? {};
    if (typeof chat !== 'string' || typeof id !== 'string' || !chat || !id) {
      return { estado: 400, cuerpo: { error: 'Se requieren el chat y el mensaje' } };
    }
    // Primero el rechazo: antes de leer nada.
    if (!(await vigilados.esVigilado(chat))) return { estado: 403, cuerpo: { error: 'chat no vigilado' } };
    const m = await almacen.buscarMensaje({ chat, id });
    if (!m || m.tipo !== 'audio') return { estado: 404, cuerpo: { error: 'mensaje no encontrado' } };
    const hallado = await almacen.localizarMedio({ mediaId: m.mediaId, mimetype: m.mimetype });
    if (!hallado) return { estado: 409, cuerpo: { error: 'El audio no está guardado: primero hay que cargarlo.' } };

    const clave = `${chat}|${id}`;
    if (!enCurso.has(clave)) enCurso.set(clave, ejecutar(m, hallado).finally(() => enCurso.delete(clave)));
    return enCurso.get(clave);
  };
}
