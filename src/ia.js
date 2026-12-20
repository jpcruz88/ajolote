// Pide texto a un proveedor de IA según el orden que eligió el dueño. Si uno no responde (sin saldo, saturado,
// clave mala o caído) pasa al siguiente. Solo texto: audios e imágenes se tratan aparte.
import { readFile, writeFile, rename } from 'node:fs/promises';

export const PROVEEDORES = ['gemini', 'deepseek', 'openrouter'];
const NOMBRES = { gemini: 'Gemini', deepseek: 'DeepSeek', openrouter: 'OpenRouter' };
const URL_COMPATIBLE = {
  deepseek: 'https://api.deepseek.com/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};
export const nombreProveedor = (id) => NOMBRES[id] ?? id;

const completarOrden = (lista) => [...new Set([...(Array.isArray(lista) ? lista : []), ...PROVEEDORES])].filter((id) => PROVEEDORES.includes(id));

export function crearOrden({ archivo }) {
  return {
    leer: async () => completarOrden(await readFile(archivo, 'utf8').then(JSON.parse).catch(() => [])),
    async guardar(lista) {
      await writeFile(`${archivo}.tmp`, JSON.stringify(completarOrden(lista)));
      await rename(`${archivo}.tmp`, archivo);
    },
  };
}

function peticion(id, { apiKey, model }, { prompt, esquema }) {
  if (id === 'gemini') {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', ...(esquema ? { responseSchema: esquema } : {}) } },
      leer: (j) => j.candidates?.[0]?.content?.parts?.[0]?.text,
    };
  }
  // DeepSeek y OpenRouter no reciben el esquema de Gemini: se les describe en el texto.
  const forma = esquema ? `\n\nResponde solo con un JSON que cumpla este esquema: ${JSON.stringify(esquema)}` : '';
  return {
    url: URL_COMPATIBLE[id],
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: { model, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt + forma }] },
    leer: (j) => j.choices?.[0]?.message?.content,
  };
}

export function crearIA({ proveedores, orden = async () => PROVEEDORES, fetchFn = fetch }) {
  async function pedir(id, datos) {
    const p = peticion(id, proveedores[id], datos);
    const res = await fetchFn(p.url, { method: 'POST', headers: p.headers, body: JSON.stringify(p.body) });
    if (!res.ok) throw Object.assign(new Error(`${NOMBRES[id]} respondió ${res.status}`), { motivo: String(res.status) });
    const texto = p.leer(await res.json())?.trim();
    if (!texto) throw Object.assign(new Error(`${NOMBRES[id]} no devolvió texto`), { motivo: 'sin texto' });
    return texto;
  }

  return {
    // Para el panel: el orden actual y cuáles tienen clave.
    async estado() {
      return completarOrden(await orden()).map((id) => ({ id, nombre: NOMBRES[id], listo: Boolean(proveedores[id]?.apiKey), modelo: proveedores[id]?.model ?? '' }));
    },
    async generar(datos) {
      const usables = completarOrden(await orden()).filter((id) => proveedores[id]?.apiKey);
      const fallos = [];
      for (const id of usables) {
        try {
          return { texto: await pedir(id, datos), proveedor: id, saltados: fallos.map((f) => f.id) };
        } catch (e) {
          fallos.push({ id, error: e });
        }
      }
      // Con un solo proveedor se conserva su error tal cual.
      if (fallos.length === 1) throw fallos[0].error;
      const detalle = fallos.map((f) => `${NOMBRES[f.id]} ${f.error.motivo ?? 'sin conexión'}`).join(', ');
      throw Object.assign(new Error(`Ningún proveedor de IA respondió: ${detalle}`), { sinProveedor: true });
    },
  };
}
