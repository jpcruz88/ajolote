// Saca de cada enlace lo que dice, según de dónde venga. `textoAutor` es lo que escribió quien publicó:
// solo de ahí se toman comandos y repositorios (lo que la IA oye o ve en un video no cuenta).
import { origenDe, repoDe } from './enlaces.js';

const MAX_TEXTO = 20000;
const MAX_CORTOS = 5;
const fallo = (mensaje, definitivo = true) => Object.assign(new Error(mensaje), { definitivo });
const recortar = (t) => String(t ?? '').slice(0, MAX_TEXTO);

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
const desescapar = (t) => String(t).replace(/&(#x?[0-9a-f]+|\w+);/gi, (todo, e) => {
  if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? todo;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : todo;
});

// Texto legible de un HTML, conservando los saltos de línea (los comandos deben quedar tal cual).
const aTexto = (html) => desescapar(String(html)
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/pre|\/tr)\b[^>]*>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const meta = (html, nombre) => desescapar(new RegExp(`<meta[^>]+(?:property|name)="${nombre}"[^>]+content="([^"]*)"`, 'i').exec(html)?.[1] ?? '');

async function deGithub(url, { dueno, repo }, { descargar }) {
  const base = `https://api.github.com/repos/${dueno}/${repo}`;
  let datos;
  try {
    datos = JSON.parse((await descargar(base, { cabeceras: { accept: 'application/vnd.github+json' } })).texto);
  } catch (e) {
    // La API responde 403 al pasarse del límite por hora: se reintenta otro día.
    if (/sesión|no deja entrar/.test(e.message)) throw fallo('GitHub no respondió (límite de consultas)', false);
    throw e;
  }
  const readme = await descargar(`${base}/readme`, { cabeceras: { accept: 'application/vnd.github.raw' } }).then((r) => r.texto, () => '');
  const textoAutor = recortar([datos.description, datos.homepage, readme].filter(Boolean).join('\n'));
  const ficha = [datos.description, datos.language && `Lenguaje: ${datos.language}`, datos.stargazers_count !== undefined && `Estrellas: ${datos.stargazers_count}`, datos.license?.spdx_id && `Licencia: ${datos.license.spdx_id}`].filter(Boolean).join('\n');
  return { titulo: datos.full_name ?? `${dueno}/${repo}`, texto: recortar(`${ficha}\n\n${readme}`), textoAutor };
}

async function dePagina(url, { descargar }) {
  const r = await descargar(url);
  if (!/^(text\/(html|plain|markdown)|application\/(xhtml\+xml|json))?$/.test(r.tipo)) throw fallo('No es una página de texto');
  const html = r.texto;
  const titulo = desescapar(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim() || meta(html, 'og:title');
  const descripcion = meta(html, 'og:description') || meta(html, 'description');
  if (/\/(log-?in|sign-?in|checkpoint)\b/i.test(new URL(r.url).pathname) || (origenDe(url) === 'facebook' && !descripcion)) throw fallo('La página pide iniciar sesión');
  const cuerpo = aTexto(html);
  const texto = [descripcion, cuerpo].filter(Boolean).join('\n\n');
  if (texto.length < 20) throw fallo('La página no trae texto que leer');
  const repos = [...html.matchAll(/href="(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)/g)].map((m) => m[1]);
  return { titulo, texto: recortar(texto), textoAutor: recortar([texto, ...new Set(repos)].join('\n')) };
}

async function deX(url, { descargar }) {
  const r = await descargar(`https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`);
  const d = JSON.parse(r.texto);
  const texto = aTexto(d.html ?? '');
  if (!texto) throw fallo('No se pudo leer la publicación');
  // Los enlaces de una publicación llegan acortados: se abren para saber a dónde van.
  const cortos = [...new Set(String(d.html).match(/https:\/\/t\.co\/\w+/g) ?? [])].slice(0, MAX_CORTOS);
  const destinos = await Promise.all(cortos.map((c) => descargar(c).then((x) => x.url, () => null)));
  const textoAutor = [texto, ...destinos.filter((u) => u && !u.startsWith('https://t.co/'))].join('\n');
  return { titulo: `Publicación de ${d.author_name ?? 'X'}`, texto: textoAutor, textoAutor };
}

async function deYoutube(url, { descargar }) {
  const html = (await descargar(url)).texto;
  const titulo = meta(html, 'title') || meta(html, 'og:title');
  let descripcion = '';
  const crudo = /"shortDescription":"((?:[^"\\]|\\.)*)"/.exec(html)?.[1];
  try { descripcion = crudo ? JSON.parse(`"${crudo}"`) : ''; } catch { /* sin descripción */ }
  return { titulo, texto: recortar(`${titulo}\n${descripcion}`), textoAutor: recortar(descripcion), videoYoutube: url };
}

async function deInstagram(url, { video }) {
  const { descripcion = '', resumen = '', sinVideo = false } = await video(url);
  if (!descripcion && !resumen) throw fallo('No se pudo ver la publicación', false);
  const texto = [descripcion && `Pie de la publicación: ${descripcion}`, resumen && `Lo que muestra el video: ${resumen}`].filter(Boolean).join('\n\n');
  return { titulo: '', texto: recortar(texto), textoAutor: recortar(descripcion), sinVideo };
}

export function obtenerContenido(url, piezas) {
  const origen = origenDe(url);
  if (origen === 'github' && repoDe(url)) return deGithub(url, repoDe(url), piezas);
  if (origen === 'instagram') return deInstagram(url, piezas);
  if (origen === 'x') return deX(url, piezas);
  if (origen === 'youtube') return deYoutube(url, piezas);
  return dePagina(url, piezas);
}
