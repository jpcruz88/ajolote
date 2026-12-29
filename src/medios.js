// Transcribe audios y describe imágenes con Gemini (REST); las imágenes pueden ir también por OpenRouter.
// Cachea el resultado en <ruta>.txt.
import { readFile, writeFile } from 'node:fs/promises';

const PROMPTS = {
  audio: 'Transcribe este audio en el idioma en que se habla, sin traducir, tal cual. Si no se entiende, dilo.',
  imagen: 'Describe esta imagen con detalle en español, en dos o tres frases: qué se ve y qué parece ser (captura de pantalla, documento, foto, plano, factura…). Copia todo el texto visible tal cual, sin corregirlo, con sus cifras, nombres y mensajes de error.',
};

async function conGemini({ prompt, mimeType, datos, apiKey, model, fetchFn }) {
  // La clave va en cabecera, no en la URL, para que no aparezca en errores ni logs.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: datos } }] }] }),
  });
  if (!res.ok) throw new Error(`Gemini respondió ${res.status}`);
  const json = await res.json();
  const texto = json?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
  if (!texto) throw new Error('Gemini no devolvió texto');
  return texto;
}

async function conOpenRouter({ prompt, mimeType, datos, apiKey, model, fetchFn }) {
  const res = await fetchFn('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mimeType};base64,${datos}` } }] }] }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`OpenRouter respondió ${res.status}`);
  const texto = (await res.json())?.choices?.[0]?.message?.content?.trim();
  if (!texto) throw new Error('OpenRouter no devolvió texto');
  return texto;
}

export async function procesarMedio({
  tipo,
  ruta,
  mimetype,
  apiKey,
  model = 'gemini-3.1-flash-lite',
  fetchFn = fetch,
  transcribirLocal,
  openrouter, // { apiKey, model, primero } — solo para imágenes
}) {
  const prompt = PROMPTS[tipo];
  if (!prompt) throw new Error(`tipo de medio no soportado: ${tipo}`);

  const rutaTxt = `${ruta}.txt`;
  try {
    return await readFile(rutaTxt, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  // Los audios se transcriben primero en este equipo (gratis y sin enviarlos); Gemini queda de respaldo.
  if (tipo === 'audio' && transcribirLocal) {
    try {
      const local = String(await transcribirLocal({ ruta })).trim();
      if (local) { await writeFile(rutaTxt, local); return local; }
    } catch (cause) {
      if (!apiKey) throw new Error('no se pudo procesar el medio', { cause });
      console.error('transcripción local fallida, se usa Gemini:', String(cause.message).slice(0, 160));
    }
  }

  try {
    const datos = (await readFile(ruta)).toString('base64');
    const pedido = { prompt, datos, mimeType: String(mimetype || '').split(';')[0].trim(), fetchFn };
    const respaldo = tipo === 'imagen' && openrouter?.apiKey;
    const intentos = [];
    if (apiKey || !respaldo) intentos.push(() => conGemini({ ...pedido, apiKey, model }));
    if (respaldo) intentos.push(() => conOpenRouter({ ...pedido, apiKey: openrouter.apiKey, model: openrouter.model }));
    if (respaldo && await openrouter.primero?.()) intentos.reverse();
    let fallo;
    for (const intentar of intentos) {
      try {
        const texto = await intentar();
        await writeFile(rutaTxt, texto);
        return texto;
      } catch (e) {
        fallo = e;
      }
    }
    throw fallo;
  } catch (cause) {
    throw new Error('no se pudo procesar el medio', { cause });
  }
}
