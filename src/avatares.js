// Fotos de perfil de personas y grupos. WhatsApp las sirve desde direcciones que caducan, así que se
// descargan una vez y se guardan en datos/avatares. Sin foto también se recuerda (un rato) para no
// preguntar a Evolution cada vez que se abre el panel.
import { mkdir, rename, rm, stat, writeFile, utimes } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const JID = /^[A-Za-z0-9._-]{1,80}@(s\.whatsapp\.net|g\.us|lid)$/;
const MAX_BYTES = 2 * 1024 * 1024;
const DIA = 24 * 60 * 60 * 1000;
const TIPOS = [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']];

// El tipo sale de los primeros bytes: lo que diga el servidor no cuenta.
function detectarTipo(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 11 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Solo servidores de WhatsApp por https: la dirección viene de Evolution y no se sigue a ciegas.
function urlPermitida(texto) {
  try {
    const u = new URL(texto);
    return u.protocol === 'https:' && (u.hostname === 'whatsapp.net' || u.hostname.endsWith('.whatsapp.net'));
  } catch { return false; }
}

export function crearAvatares({ dir, evolution, fetchFn = fetch, ahora = Date.now, vigenciaMs = 7 * DIA, sinFotoMs = DIA, simultaneos = 3 }) {
  const carpeta = join(dir, 'avatares');
  const enCurso = new Map();
  const espera = [];
  let activos = 0;

  // Un tope de descargas a la vez: la lista del panel pide decenas de fotos de golpe.
  function conCupo(tarea) {
    return new Promise((resolver, rechazar) => {
      const correr = () => {
        activos += 1;
        tarea().then(resolver, rechazar).finally(() => { activos -= 1; espera.shift()?.(); });
      };
      if (activos < simultaneos) correr(); else espera.push(correr);
    });
  }

  const base = (jid) => join(carpeta, createHash('sha256').update(jid).digest('hex').slice(0, 24));
  const edad = async (ruta) => { try { return ahora() - (await stat(ruta)).mtimeMs; } catch { return null; } };

  async function guardada(jid) {
    for (const [ext, tipo] of TIPOS) {
      const ruta = `${base(jid)}.${ext}`;
      const e = await edad(ruta);
      if (e !== null) return { ruta, tipo, edad: e };
    }
    return null;
  }

  async function traer(jid) {
    const url = await evolution.urlFotoPerfil(jid);
    if (!url) return 'sin-foto';
    if (!urlPermitida(url)) return 'sin-foto';
    const r = await fetchFn(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return 'error';
    const buffer = Buffer.from(await r.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_BYTES) return 'error';
    const ext = detectarTipo(buffer);
    if (!ext) return 'error';
    await mkdir(carpeta, { recursive: true });
    for (const [otra] of TIPOS) if (otra !== ext) await rm(`${base(jid)}.${otra}`, { force: true });
    const parcial = `${base(jid)}.parcial`;
    await writeFile(parcial, buffer);
    await rename(parcial, `${base(jid)}.${ext}`);
    await rm(`${base(jid)}.nada`, { force: true });
    return 'ok';
  }

  async function resolver(jid) {
    const vieja = await guardada(jid);
    if (vieja && vieja.edad < vigenciaMs) return vieja;
    const marca = `${base(jid)}.nada`;
    if (!vieja) {
      const e = await edad(marca);
      if (e !== null && e < sinFotoMs) return null;
    }
    let resultado = 'error';
    try { resultado = await conCupo(() => traer(jid)); } catch { resultado = 'error'; }
    if (resultado === 'ok') return guardada(jid);
    if (resultado === 'sin-foto') {
      // La foto se quitó: se borra la guardada y se recuerda que no hay.
      for (const [ext] of TIPOS) await rm(`${base(jid)}.${ext}`, { force: true });
      await mkdir(carpeta, { recursive: true });
      await writeFile(marca, '');
      await utimes(marca, new Date(ahora()), new Date(ahora()));
      return null;
    }
    return vieja; // error de red: se sigue con la foto vieja, si la hay
  }

  return {
    async obtener(jid) {
      if (typeof jid !== 'string' || !JID.test(jid)) return { estado: 404, cuerpo: { error: 'no encontrado' } };
      if (!enCurso.has(jid)) enCurso.set(jid, resolver(jid).finally(() => enCurso.delete(jid)));
      const f = await enCurso.get(jid).catch(() => null);
      return f ? { estado: 200, archivo: { ruta: f.ruta, tipo: f.tipo } } : { estado: 404, cuerpo: { error: 'no encontrado' } };
    },
  };
}
