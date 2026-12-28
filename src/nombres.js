// Nombres de las personas. El historial que manda WhatsApp trae, de quien no está en la agenda del mensaje,
// su número interno (por ejemplo 100000000000001@lid) en lugar del nombre. Los nombres sí se conocen por la
// lista de contactos de Evolution: aquí se resuelven al mostrar un mensaje o al armar un resumen, sin tocar
// lo que está guardado.
const SOLO_NUMERO = /^\d{6,}$/;
export const esNombre = (n) => typeof n === 'string' && n.trim() !== '' && !SOLO_NUMERO.test(n.trim());

// mapa: Map de jid (número o @lid) -> nombre. Puede faltar si Evolution no responde.
export function nombreMostrable(m, mapa) {
  if (m.propio) return m.nombre || 'Yo';
  const delMapa = m.autor ? mapa?.get(m.autor) : undefined;
  if (esNombre(delMapa)) return delMapa;
  if (esNombre(m.nombre)) return m.nombre;
  const id = String(m.autor || m.nombre || '').split('@')[0];
  return id ? `Contacto sin nombre (…${id.slice(-4)})` : 'Alguien del grupo';
}

// "@100000000000001" dentro de un texto es una mención: si se sabe de quién es, pasa a "@Nombre".
export function resolverMenciones(texto, mapa) {
  if (typeof texto !== 'string' || !mapa) return texto;
  return texto.replace(/@(\d{8,})/g, (entero, digitos) => {
    const nombre = mapa.get(`${digitos}@lid`) ?? mapa.get(`${digitos}@s.whatsapp.net`);
    return esNombre(nombre) ? `@${nombre}` : entero;
  });
}

// Quienes han escrito en un grupo y tienen nombre conocido: a ellos se les puede etiquetar.
export function participantes(mensajes, mapa) {
  const porNombre = new Map();
  for (const m of mensajes) {
    if (m.propio || !m.autor) continue;
    const nombre = nombreMostrable(m, mapa);
    // El más reciente gana: la misma persona puede haber escrito antes con su número y ahora con su @lid.
    if (mapa?.get(m.autor) === nombre || m.nombre === nombre) porNombre.set(nombre, m.autor);
  }
  return [...porNombre].map(([nombre, jid]) => ({ nombre, jid }));
}

// Al enviar, WhatsApp solo etiqueta si el texto lleva "@<dígitos>" y el id va aparte en la lista de menciones.
export function etiquetar(texto, personas) {
  let salida = texto;
  const menciones = new Set();
  for (const { nombre, jid } of [...personas].sort((a, b) => b.nombre.length - a.nombre.length)) {
    const digitos = jid.split('@')[0].split(':')[0];
    const patron = new RegExp(`(?<![\\p{L}\\p{N}._-])@(?:${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])|${digitos}(?!\\d))`, 'giu');
    salida = salida.replace(patron, () => { menciones.add(jid); return `@${digitos}`; });
  }
  const desconocidas = [...salida.matchAll(/(?<![\p{L}\p{N}._-])@([\p{L}][\p{L}\p{N}_]*)/gu)].map((m) => `@${m[1]}`);
  return { texto: salida, menciones: [...menciones], desconocidas };
}

// Copias de los mensajes con el nombre de quien escribió y las menciones resueltos.
export function conNombres(mensajes, mapa) {
  return mensajes.map((m) => ({
    ...m,
    nombre: nombreMostrable(m, mapa),
    texto: resolverMenciones(m.texto, mapa),
  }));
}
