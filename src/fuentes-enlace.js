// Saca de cada enlace lo que dice, según de dónde venga. `textoAutor` es lo que escribió quien publicó:
// solo de ahí se toman comandos y repositorios (lo que la IA oye o ve en un video no cuenta).
import { origenDe, repoDe } from './enlaces.js';
import { leerHtml } from './html.js';

const MAX_TEXTO = 20000;
const MAX_CORTOS = 5;
const fallo = (mensaje, definitivo = true) => Object.assign(new Error(mensaje), { definitivo });
const recortar = (t) => String(t ?? '').slice(0, MAX_TEXTO);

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
  const html = leerHtml(r.texto);
  const titulo = html.titulo || (html.metas.get('og:title') ?? '');
  const descripcion = html.metas.get('og:description') || html.metas.get('description') || '';
  if (/\/(log-?in|sign-?in|checkpoint)\b/i.test(new URL(r.url).pathname) || (origenDe(url) === 'facebook' && !descripcion)) throw fallo('La página pide iniciar sesión');
  const texto = [descripcion, html.texto].filter(Boolean).join('\n\n');
  if (texto.length < 20) throw fallo('La página no trae texto que leer');
  const repos = html.enlaces.filter((h) => h.startsWith('https://github.com/'));
  return { titulo, texto: recortar(texto), textoAutor: recortar([texto, ...new Set(repos)].join('\n')) };
}

async function deX(url, { descargar }) {
  const r = await descargar(`https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`);
  const d = JSON.parse(r.texto);
  const texto = leerHtml(d.html ?? '').texto;
  if (!texto) throw fallo('No se pudo leer la publicación');
  // Los enlaces de una publicación llegan acortados: se abren para saber a dónde van.
  const cortos = [...new Set(String(d.html).match(/https:\/\/t\.co\/\w+/g) ?? [])].slice(0, MAX_CORTOS);
  // A veces el acortador no redirige: responde una página que salta al destino.
  const destino = (x) => (x.url.startsWith('https://t.co/') ? /URL=(https?:\/\/[^"'>\s]{1,2000})/i.exec(x.texto)?.[1] ?? null : x.url);
  const destinos = await Promise.all(cortos.map((c) => descargar(c).then(destino, () => null)));
  const textoAutor = [texto, ...destinos.filter(Boolean)].join('\n');
  return { titulo: `Publicación de ${d.author_name ?? 'X'}`, texto: textoAutor, textoAutor };
}

async function deYoutube(url, { descargar }) {
  const html = (await descargar(url)).texto;
  const { metas } = leerHtml(html);
  const titulo = metas.get('title') || metas.get('og:title') || '';
  let descripcion = '';
  const crudo = /"shortDescription":"((?:[^"\\]|\\.)*)"/.exec(html)?.[1];
  try { descripcion = crudo ? JSON.parse(`"${crudo}"`) : ''; } catch { /* sin descripción */ }
  if (!titulo && !descripcion) throw fallo('El video no está disponible');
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
  // Solo publicaciones: con un perfil, yt-dlp recorrería todos sus videos con la sesión del dueño.
  if (origen === 'instagram' && /\/(p|reels?|tv)\//.test(new URL(url).pathname)) return deInstagram(url, piezas);
  if (origen === 'x') return deX(url, piezas);
  if (origen === 'youtube') return deYoutube(url, piezas);
  return dePagina(url, piezas);
}
