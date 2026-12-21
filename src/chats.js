// Une lo que entrega Evolution (chats, contactos, grupos y nombres recordados) en una sola lista ordenada.
// Los nombres que no empiezan con letra o número (".", emojis, signos) van al final: son ruido, no contactos.
const empiezaConLetra = (n) => /^[\p{L}\p{N}]/u.test(String(n ?? '').trim());
const porNombre = (a, b) => {
  const ga = empiezaConLetra(a.nombre) ? 0 : 1;
  const gb = empiezaConLetra(b.nombre) ? 0 : 1;
  if (ga !== gb) return ga - gb;
  return String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es');
};

export function unirChats({ chats, contactos, gruposVigentes, recordados }) {
  const porJid = new Map();
  for (const c of [...chats, ...contactos]) {
    const jid = c?.remoteJid;
    if (!jid) continue;
    const grupo = jid.endsWith('@g.us');
    if (grupo && gruposVigentes) continue; // con la lista oficial, los grupos salen de ahí
    if (!grupo && !/@(s\.whatsapp\.net|lid)$/.test(jid)) continue;
    const nombre = c.pushName ?? null;
    const previo = porJid.get(jid);
    if (!previo || (previo.nombre == null && nombre != null)) {
      porJid.set(jid, grupo ? { jid, nombre, grupo: true } : { jid, nombre });
    }
  }
  for (const g of gruposVigentes ?? []) {
    if (typeof g?.id === 'string' && g.id.endsWith('@g.us')) {
      porJid.set(g.id, { jid: g.id, nombre: g.subject ?? null, grupo: true });
    }
  }
  // El nombre oficial recordado vale más que el de la lista de contactos.
  for (const [jid, nombre] of recordados) porJid.set(jid, { jid, nombre, grupo: true });
  const clave = (n) => String(n ?? '').trim().toLowerCase();
  // Una misma persona aparece como número y como @lid: se queda el número.
  const conNumero = new Set();
  for (const x of porJid.values()) {
    if (x.jid.endsWith('@s.whatsapp.net') && x.nombre != null) conNumero.add(clave(x.nombre));
  }
  return [...porJid.values()]
    .filter((x) => !(x.jid.endsWith('@lid') && x.nombre != null && conNumero.has(clave(x.nombre))))
    .sort(porNombre);
}

// Una misma persona puede estar guardada como número y como @lid. Si comparten nombre (y solo hay un número con ese nombre)
// devuelve las parejas [lid, número] para unirlas. Los grupos y los nombres vacíos no cuentan.
export function parejasDelMismoContacto(chats) {
  const clave = (n) => String(n ?? '').trim().toLowerCase();
  const porNombre = new Map();
  for (const c of chats) {
    const k = clave(c.nombre);
    if (c.esGrupo || !k || !/@(s\.whatsapp\.net|lid)$/.test(c.jid)) continue;
    const g = porNombre.get(k) ?? { numeros: [], lids: [] };
    (c.jid.endsWith('@lid') ? g.lids : g.numeros).push(c.jid);
    porNombre.set(k, g);
  }
  return [...porNombre.values()].filter((g) => g.numeros.length === 1).flatMap((g) => g.lids.map((lid) => [lid, g.numeros[0]]));
}
