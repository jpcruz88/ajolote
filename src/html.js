// Lectura de HTML ajeno en una sola pasada: una página hecha a propósito no puede atascar el proceso
// (las expresiones con retroceso sobre megabytes sí podían).
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
export const desescapar = (t) => String(t).replace(/&(#x?[0-9a-f]{1,8}|\w{1,10});/gi, (todo, e) => {
  if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? todo;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : todo;
});

const MAX_ETIQUETA = 4000;
const SIN_TEXTO = new Set(['script', 'style', 'noscript', 'svg', 'title']);
const CORTAN_LINEA = new Set(['br', '/p', '/div', '/li', '/h1', '/h2', '/h3', '/h4', '/h5', '/h6', '/pre', '/tr']);

// El atributo solo puede empezar donde empieza una palabra: así la búsqueda no vuelve atrás.
function atributos(etiqueta) {
  const a = {};
  for (const [, nombre, valor] of etiqueta.matchAll(/(?<![\w:-])([\w:-]+)="([^"]*)"/g)) a[nombre.toLowerCase()] = desescapar(valor);
  return a;
}

export function leerHtml(html) {
  const metas = new Map();
  const enlaces = [];
  const trozos = [];
  let titulo = '';
  let i = 0;
  while (i < html.length) {
    const abre = html.indexOf('<', i);
    if (abre < 0) { trozos.push(html.slice(i)); break; }
    trozos.push(html.slice(i, abre));
    if (html.startsWith('<!--', abre)) {
      const fin = html.indexOf('-->', abre + 4);
      if (fin < 0) break;
      i = fin + 3;
      continue;
    }
    const cierra = html.indexOf('>', abre + 1);
    if (cierra < 0) { trozos.push(html.slice(abre)); break; }
    const etiqueta = html.slice(abre, Math.min(cierra + 1, abre + MAX_ETIQUETA));
    const nombre = /^<(\/?[a-z][a-z0-9]{0,15})/i.exec(etiqueta)?.[1].toLowerCase();
    i = cierra + 1;
    trozos.push(CORTAN_LINEA.has(nombre) ? '\n' : ' ');
    if (nombre === 'meta') {
      const a = atributos(etiqueta);
      const clave = a.property ?? a.name;
      if (clave && a.content !== undefined && !metas.has(clave)) metas.set(clave, a.content);
    } else if (nombre === 'a') {
      const href = atributos(etiqueta).href;
      if (href) enlaces.push(href);
    } else if (SIN_TEXTO.has(nombre)) {
      const cierre = new RegExp(`</${nombre}(?![a-z0-9])`, 'ig');
      cierre.lastIndex = i;
      const fin = cierre.exec(html);
      if (!fin) break;
      if (nombre === 'title') titulo ||= desescapar(html.slice(i, Math.min(fin.index, i + 500))).trim();
      i = fin.index;
    }
  }
  const texto = desescapar(trozos.join('')).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { titulo, texto, metas, enlaces };
}
