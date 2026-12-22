// Enlaces de un mensaje: sacarlos, dejarlos en una sola forma y saber de qué tipo son.
const PATRON = /https?:\/\/[^\s<>"'«»“”]+/g;

// Quita la puntuación final; un paréntesis o corchete solo sobra si no se abrió dentro del enlace, y «_» o «*»
// solo si son el formato de WhatsApp que también lo abre (muchos identificadores terminan en ellos).
function recortar(u, antes) {
  let t = u;
  for (;;) {
    const c = t.at(-1);
    if ('.,;:!?'.includes(c) || ((c === '_' || c === '*') && c === antes)) t = t.slice(0, -1);
    else if (c === ')' && t.split(')').length > t.split('(').length) t = t.slice(0, -1);
    else if (c === ']' && t.split(']').length > t.split('[').length) t = t.slice(0, -1);
    else return t;
  }
}

const MAX_ENLACE = 2000;
// Sitios conocidos: todas sus variantes (http, www, m, twitter) quedan en una sola.
const SITIOS = { 'instagram.com': 'www.instagram.com', 'x.com': 'x.com', 'twitter.com': 'x.com', 'github.com': 'github.com', 'facebook.com': 'www.facebook.com' };
const RASTREO = /^(utm_.*|igsh|igshid|si|fbclid|gclid|mibextid)$/;
const sinWww = (host) => host.replace(/^(www|m)\./, '');

export function normalizarEnlace(texto) {
  let u;
  try { u = new URL(String(texto)); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = sinWww(u.hostname);
  const video = host === 'youtu.be' ? u.pathname.slice(1) : host === 'youtube.com' ? (/^\/shorts\/([\w-]+)/.exec(u.pathname)?.[1] ?? (u.pathname === '/watch' ? u.searchParams.get('v') : null)) : null;
  if (video && /^[\w-]+$/.test(video)) return `https://www.youtube.com/watch?v=${video}`;
  const deX = host === 'x.com' || host === 'twitter.com';
  for (const clave of [...u.searchParams.keys()]) if (RASTREO.test(clave) || (deX && (clave === 's' || clave === 't'))) u.searchParams.delete(clave);
  u.searchParams.sort();
  u.hash = '';
  if (Object.hasOwn(SITIOS, host)) {
    u.protocol = 'https:';
    u.hostname = SITIOS[host];
    const camino = u.pathname.replace(/\/+$/, '');
    u.pathname = host === 'instagram.com' ? `${camino}/` : camino || '/';
  }
  return u.href;
}

export function extraerEnlaces(texto) {
  const fuente = String(texto ?? '');
  const hallados = [...fuente.matchAll(PATRON)].filter((m) => m[0].length <= MAX_ENLACE);
  return [...new Set(hallados.map((m) => normalizarEnlace(recortar(m[0], fuente[m.index - 1]))).filter(Boolean))];
}

const ORIGENES = { 'github.com': 'github', 'youtube.com': 'youtube', 'youtu.be': 'youtube', 'instagram.com': 'instagram', 'x.com': 'x', 'twitter.com': 'x', 'facebook.com': 'facebook', 'fb.watch': 'facebook' };
export function origenDe(url) {
  const host = sinWww(new URL(url).hostname);
  return Object.hasOwn(ORIGENES, host) ? ORIGENES[host] : 'pagina';
}

// Rutas de GitHub que parecen «dueño/repositorio» y no lo son.
const NO_DUENOS = new Set(['features', 'topics', 'collections', 'marketplace', 'sponsors', 'orgs', 'users', 'settings', 'about', 'blog', 'apps', 'login', 'search', 'trending', 'explore', 'pricing']);
export function repoDe(url) {
  if (origenDe(url) !== 'github') return null;
  const [dueno, nombre] = new URL(url).pathname.split('/').filter(Boolean);
  const repo = nombre?.replace(/\.git$/, '');
  if (!repo || NO_DUENOS.has(dueno.toLowerCase()) || !/^[\w.-]+$/.test(dueno) || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo)) return null;
  return { dueno, repo };
}

const DOCUMENTOS = /(^|\.)(1drv\.ms|onedrive\.live\.com|sharepoint\.com|drive\.google\.com|docs\.google\.com|dropbox\.com)$/;
const ACCESO = /^(token|key|code|signature|sig|auth|x-amz-signature)$|_token$/i;
const SESION = /\/(log-?in|sign-?in|log-?out|unsubscribe)(\/|$)/i;
export function abrirAMano(url) {
  const u = new URL(url);
  return DOCUMENTOS.test(u.hostname) || [...u.searchParams.keys()].some((k) => ACCESO.test(k)) || SESION.test(u.pathname);
}
