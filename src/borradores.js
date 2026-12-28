// Respuestas redactadas que esperan la aprobación del dueño. Aquí no se envía nada (ver envio.js).
import { readFile, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export const MAX_TEXTO = 4000;
const MAX_HISTORIAL = 500;

export const errorDeEntrada = (mensaje) => Object.assign(new Error(mensaje), { entrada: true });

export function textoValido(texto) {
  const limpio = typeof texto === 'string' ? texto.trim() : '';
  if (!limpio) throw errorDeEntrada('El mensaje está vacío');
  if (limpio.length > MAX_TEXTO) throw errorDeEntrada(`El mensaje pasa de ${MAX_TEXTO} caracteres`);
  return limpio;
}

export function crearBorradores({ archivo, ahora = () => new Date() }) {
  let cola = Promise.resolve();
  const leer = async () => JSON.parse(await readFile(archivo, 'utf8').catch((e) => { if (e.code === 'ENOENT') return '[]'; throw e; }));
  // Lectura y escritura en fila: dos toques a la vez no pueden tomar el mismo borrador.
  function cambiar(fn) {
    const hecho = cola.catch(() => {}).then(async () => {
      const lista = await leer();
      const { nueva = lista, resultado } = fn(lista);
      await writeFile(`${archivo}.tmp`, JSON.stringify(nueva.slice(-MAX_HISTORIAL)), { mode: 0o600 });
      await rename(`${archivo}.tmp`, archivo);
      return resultado;
    });
    cola = hecho;
    return hecho;
  }
  // `chats` puede ser un id o todas las formas de un mismo chat (número y @lid).
  const es = (chats) => { const s = new Set([chats].flat()); return (b) => s.has(b.chat); };
  const sinPendientes = (lista, chats) => lista.filter((b) => !(b.estado === 'pendiente' && es(chats)(b)));
  const pendientes = async () => (await leer()).filter((b) => b.estado === 'pendiente');

  return {
    pendientes,
    porChat: async (chats) => (await pendientes()).find(es(chats)) ?? null,
    async proponer({ chat, formas = chat, texto, motivo, responde, autor = 'agente' }) {
      const borrador = { id: randomUUID(), chat, texto: textoValido(texto), motivo: String(motivo ?? '').trim().slice(0, 500), autor, estado: 'pendiente', creado: ahora().toISOString(), ...(responde ? { responde: String(responde) } : {}) };
      return cambiar((lista) => ({ nueva: [...sinPendientes(lista, formas), borrador], resultado: borrador }));
    },
    // Aparta un pendiente para enviarlo; null si ya no está (enviado, descartado o reemplazado).
    tomar: (id) => cambiar((lista) => {
      const b = lista.find((x) => x.id === id && x.estado === 'pendiente');
      if (!b) return { resultado: null };
      return { nueva: lista.map((x) => (x === b ? { ...x, estado: 'enviando' } : x)), resultado: b };
    }),
    // Si mientras salía llegó otro borrador del mismo chat, el nuevo manda.
    devolver: (id) => cambiar((lista) => {
      const b = lista.find((x) => x.id === id);
      const estado = lista.some((x) => x.estado === 'pendiente' && x.chat === b?.chat) ? 'descartado' : 'pendiente';
      return { nueva: lista.map((x) => (x === b ? { ...x, estado } : x)) };
    }),
    // Al arrancar: lo que quedó a medio enviar vuelve a la vista, con el aviso.
    recuperar: () => cambiar((lista) => ({ nueva: lista.map((b) => (b.estado === 'enviando' ? { ...b, estado: 'pendiente', motivo: `No se sabe si salió: revisa WhatsApp antes de enviar. ${b.motivo}`.trim() } : b)) })),
    enviado: (id, texto) => cambiar((lista) => ({ nueva: lista.map((b) => (b.id === id ? { ...b, estado: 'enviado', original: b.texto, texto, enviado: ahora().toISOString() } : b)) })),
    descartar: (id) => cambiar((lista) => {
      const b = lista.find((x) => x.id === id && x.estado === 'pendiente');
      return { nueva: lista.map((x) => (x === b ? { ...x, estado: 'descartado' } : x)), resultado: Boolean(b) };
    }),
    descartarDe: (chats) => cambiar((lista) => ({ nueva: sinPendientes(lista, chats) })),
    // Lo que el dueño cambió antes de enviar: sirve al agente para escribir más como él.
    correcciones: async (chats) => (await leer()).filter((b) => es(chats)(b) && b.estado === 'enviado' && b.original !== b.texto).slice(-20).map(({ original, texto }) => ({ original, texto })),
  };
}
