// Lleva la cuenta de lo que se gasta en Gemini: cada llamada buena anota cuántos tokens usó (nunca el contenido)
// y el panel suma el mes y el día. El costo es una estimación con los precios de lista de Google (nivel de pago,
// por millón de tokens); la cifra oficial es la de https://aistudio.google.com/spend.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { diaLocal } from './fechas.js';
import { HOST_GEMINI } from './estado-gemini.js';

const M = 1_000_000;
// Dólares por millón de tokens. Precios de gemini-3.1-flash-lite según ai.google.dev/gemini-api/docs/pricing
// (diciembre de 2026); un modelo que no esté aquí se estima con estos mismos.
const PRECIOS = {
  'gemini-3.1-flash-lite': { texto: 0.25, audio: 0.5, salida: 1.5 },
  // DeepSeek en hora pico, según api-docs.deepseek.com/quick_start/pricing (diciembre de 2026).
  'deepseek-flash': { texto: 0.3, audio: 0.3, salida: 1.2 },
};
const PRECIO_BASE = PRECIOS['gemini-3.1-flash-lite'];

export function costoDe({ modelo, entrada = 0, entradaAudio = 0, salida = 0, costo }) {
  if (Number.isFinite(costo)) return costo; // OpenRouter informa lo que cobró
  const p = PRECIOS[modelo] ?? PRECIO_BASE;
  const audio = Math.min(entradaAudio, entrada);
  return ((entrada - audio) * p.texto + audio * p.audio + salida * p.salida) / M;
}

// Qué se le pidió a Gemini, según el archivo que va dentro de la petición (el texto del chat nunca se mira).
function tipoDe(cuerpo) {
  const mime = /"mimeType":"(audio|image|video)\//.exec(typeof cuerpo === 'string' ? cuerpo : '')?.[1];
  return { audio: 'transcripcion', image: 'imagen', video: 'video' }[mime] ?? 'resumen';
}

const modeloDe = (url) => /\/models\/([^:/?]+)/.exec(String(url))?.[1] ?? 'desconocido';

const vacio = () => ({ llamadas: 0, costo: 0, porTipo: {} });

export function crearUso({ archivo, ahora = () => new Date() }) {
  async function registrar(r) {
    try {
      await mkdir(dirname(archivo), { recursive: true });
      await appendFile(archivo, JSON.stringify(r) + '\n');
    } catch {
      console.error('no se pudo anotar el uso de Gemini');
    }
  }

  return {
    // Envuelve el fetch de Gemini: tras una respuesta buena, anota los tokens que dice haber usado.
    envolver: (fetchFn = fetch) => async (url, opciones) => {
      const res = await fetchFn(url, opciones);
      if (res.ok && String(url).includes(HOST_GEMINI) && typeof res.clone === 'function') {
        try {
          const u = (await res.clone().json())?.usageMetadata;
          if (u && Number.isFinite(u.promptTokenCount)) {
            const tipo = tipoDe(opciones?.body);
            const audio = (u.promptTokensDetails ?? []).filter((d) => d.modality === 'AUDIO').reduce((s, d) => s + (d.tokenCount || 0), 0);
            const piensa = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
            await registrar({
              t: ahora().toISOString(), tipo, modelo: modeloDe(url), entrada: u.promptTokenCount,
              entradaAudio: audio || (tipo === 'transcripcion' && !u.promptTokensDetails ? u.promptTokenCount : 0),
              salida: piensa || Math.max(0, (u.totalTokenCount || 0) - u.promptTokenCount),
            });
          }
        } catch { /* contar es un extra: nunca rompe la llamada */ }
      }
      if (res.ok && /api\.deepseek\.com|openrouter\.ai/.test(String(url)) && typeof res.clone === 'function') {
        try {
          const u = (await res.clone().json())?.usage;
          if (u && Number.isFinite(u.prompt_tokens)) {
            const modelo = JSON.parse(opciones?.body ?? '{}').model ?? 'desconocido';
            await registrar({ t: ahora().toISOString(), tipo: /"type":"image_url"/.test(opciones?.body ?? '') ? 'imagen' : 'resumen', modelo, entrada: u.prompt_tokens, entradaAudio: 0, salida: u.completion_tokens || 0, ...(Number.isFinite(u.cost) ? { costo: u.cost } : {}) });
          }
        } catch { /* contar es un extra: nunca rompe la llamada */ }
      }
      return res;
    },

    async resumen() {
      let texto = '';
      try { texto = await readFile(archivo, 'utf8'); } catch { /* sin archivo: nada gastado */ }
      const hoy = diaLocal(ahora().toISOString());
      const mes = hoy.slice(0, 7);
      const r = { mes: vacio(), hoy: vacio() };
      for (const linea of texto.split('\n')) {
        let x;
        try { x = JSON.parse(linea); } catch { continue; }
        if (!x?.t) continue;
        const dia = diaLocal(x.t);
        const costo = costoDe(x);
        if (dia.slice(0, 7) === mes) {
          r.mes.llamadas += 1;
          r.mes.costo += costo;
          const t = (r.mes.porTipo[x.tipo] ??= { llamadas: 0, costo: 0 });
          t.llamadas += 1;
          t.costo += costo;
        }
        if (dia === hoy) { r.hoy.llamadas += 1; r.hoy.costo += costo; }
      }
      return r;
    },
  };
}
