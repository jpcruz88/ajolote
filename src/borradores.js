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
  const marcar = (id, cambios) => cambiar((lista) => ({ nueva: lista.map((b) => (b.id === id ? { ...b, ...cambios } : b)) }));
  const sinPendientes = (lista, chat) => lista.filter((b) => !(b.chat === chat && b.estado === 'pendiente'));
  const pendientes = async () => (await leer()).filter((b) => b.estado === 'pendiente');

  return {
    pendientes,
    porChat: async (chat) => (await pendientes()).find((b) => b.chat === chat) ?? null,
    async proponer({ chat, texto, motivo, autor = 'agente' }) {
      const borrador = { id: randomUUID(), chat, texto: textoValido(texto), motivo: String(motivo ?? '').trim().slice(0, 500), autor, estado: 'pendiente', creado: ahora().toISOString() };
      return cambiar((lista) => ({ nueva: [...sinPendientes(lista, chat), borrador], resultado: borrador }));
    },
    // Aparta un pendiente para enviarlo; null si ya no está (enviado, descartado o reemplazado).
    tomar: (id) => cambiar((lista) => {
      const b = lista.find((x) => x.id === id && x.estado === 'pendiente');
      if (!b) return { resultado: null };
      return { nueva: lista.map((x) => (x === b ? { ...x, estado: 'enviando' } : x)), resultado: b };
    }),
    devolver: (id) => marcar(id, { estado: 'pendiente' }),
    enviado: (id, texto) => cambiar((lista) => ({ nueva: lista.map((b) => (b.id === id ? { ...b, estado: 'enviado', original: b.texto, texto, enviado: ahora().toISOString() } : b)) })),
    descartar: (id) => marcar(id, { estado: 'descartado' }),
    descartarDe: (chat) => cambiar((lista) => ({ nueva: sinPendientes(lista, chat) })),
    // Lo que el dueño cambió antes de enviar: sirve al agente para escribir más como él.
    correcciones: async (chat) => (await leer()).filter((b) => b.chat === chat && b.estado === 'enviado' && b.original !== b.texto).slice(-20).map(({ original, texto }) => ({ original, texto })),
  };
}
