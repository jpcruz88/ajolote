// Descarga de direcciones que llegaron en un mensaje: solo internet público. El nombre se resuelve una vez,
// se comprueban todas sus direcciones y la conexión va a esa IP, así no puede cambiar entre revisar y pedir.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

const privadas = new BlockList();
for (const [red, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) privadas.addSubnet(red, bits, 'ipv4');
for (const [red, bits] of [['::', 127], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) privadas.addSubnet(red, bits, 'ipv6');

// BlockList aplica las reglas IPv4 también a las direcciones «::ffff:a.b.c.d».
export function esPrivada(ip) {
  const familia = isIP(ip);
  return familia === 0 || privadas.check(ip, familia === 6 ? 'ipv6' : 'ipv4');
}

const fallo = (mensaje, definitivo = true) => Object.assign(new Error(mensaje), { definitivo });
const resolverDns = (host) => lookup(host, { all: true });

const pedirReal = (url, { ip, cabeceras, signal }) => new Promise((resolve, reject) => {
  const peticion = (url.protocol === 'https:' ? https : http).get(url, {
    headers: cabeceras,
    signal,
    agent: false,
    lookup: (_host, opciones, listo) => (opciones.all ? listo(null, [ip]) : listo(null, ip.address, ip.family)),
  }, resolve);
  peticion.on('error', reject);
});

async function comprobar(url, resolver) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw fallo('Solo se abren direcciones http o https');
  if (url.port !== '') throw fallo('Solo se abren los puertos normales de la web');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let direcciones;
  if (isIP(host)) direcciones = [{ address: host, family: isIP(host) }];
  else {
    try { direcciones = await resolver(host); } catch (e) { throw fallo('No se encontró el sitio', e.code === 'ENOTFOUND'); }
  }
  if (direcciones.length === 0) throw fallo('No se encontró el sitio');
  if (direcciones.some((d) => esPrivada(d.address))) throw fallo('Apunta a la red local: no se abre');
  return direcciones[0];
}

async function leer(respuesta, maxBytes) {
  const trozos = [];
  let total = 0;
  for await (const t of respuesta) {
    trozos.push(t);
    total += t.length;
    if (total >= maxBytes) break;
  }
  return Buffer.concat(trozos).subarray(0, maxBytes).toString('utf8');
}

export async function descargar(direccion, { resolver = resolverDns, pedir = pedirReal, maxBytes = 2 * 1024 * 1024, timeoutMs = 20000, maxRedirecciones = 5, cabeceras = {} } = {}) {
  let url;
  try { url = new URL(direccion); } catch { throw fallo('La dirección no es válida'); }
  const signal = AbortSignal.timeout(timeoutMs);
  for (let salto = 0; salto <= maxRedirecciones; salto++) {
    const ip = await comprobar(url, resolver);
    const r = await pedir(url, { ip, signal, cabeceras: { 'user-agent': 'Mozilla/5.0 (compatible; Ajolote)', 'accept-language': 'es,en', 'accept-encoding': 'identity', ...cabeceras } });
    const estado = r.statusCode;
    if (estado >= 300 && estado < 400 && r.headers.location) {
      r.destroy();
      url = new URL(r.headers.location, url);
      continue;
    }
    if (estado < 200 || estado >= 300) {
      r.destroy();
      if (estado === 401 || estado === 403) throw fallo('La página pide iniciar sesión o no deja entrar');
      throw fallo(`La página respondió ${estado}`, estado < 500 && estado !== 429 && estado !== 408);
    }
    const texto = await leer(r, maxBytes);
    r.destroy();
    return { url: url.href, tipo: String(r.headers['content-type'] ?? '').split(';')[0].trim(), texto };
  }
  throw fallo('Demasiadas redirecciones');
}
