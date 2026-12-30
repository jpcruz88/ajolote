// Comprueba en el propio servidor el token que Cloudflare Access añade a cada petición (Cf-Access-Jwt-Assertion),
// para que una política mal puesta en el panel de Cloudflare no deje el panel abierto.
import { createPublicKey, verify } from 'node:crypto';

const ESPERA = 60_000; // una llave desconocida no hace pedir la lista más de una vez por minuto

const leer = (parte) => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));

export function crearVerificadorAccess({ equipo, aud, fetchFn = fetch, ahora = Date.now }) {
  const emisor = `https://${equipo.toLowerCase()}.cloudflareaccess.com`;
  let llaves = new Map();
  let pedidas = -Infinity; // solo cuentan las peticiones que salieron bien: un fallo se reintenta
  let enCurso = null;

  async function pedir() {
    const r = await fetchFn(`${emisor}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error('no se pudieron pedir las llaves de Access');
    llaves = new Map((await r.json()).keys.map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]));
    pedidas = ahora();
  }

  async function llaveDe(kid) {
    // Las peticiones que llegan juntas esperan la misma lista en vez de quedarse fuera.
    if (!llaves.has(kid) && (enCurso || ahora() - pedidas >= ESPERA)) {
      enCurso ??= pedir().finally(() => { enCurso = null; });
      await enCurso;
    }
    return llaves.get(kid);
  }

  return async function sesionValida(cabeceras) {
    try {
      const [cabecera, cuerpo, firma] = String(cabeceras['cf-access-jwt-assertion'] ?? '').split('.');
      const { alg, kid } = leer(cabecera);
      const llave = alg === 'RS256' && await llaveDe(kid);
      if (!llave || !verify('RSA-SHA256', Buffer.from(`${cabecera}.${cuerpo}`), llave, Buffer.from(firma, 'base64url'))) return false;
      const { iss, aud: destinos, exp } = leer(cuerpo);
      return iss === emisor && [destinos].flat().includes(aud) && exp * 1000 > ahora();
    } catch {
      return false;
    }
  };
}
