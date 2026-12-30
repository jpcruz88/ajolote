// Recuerda si Gemini rechaza las peticiones por falta de saldo o de cuota (HTTP 429) para avisarlo en el
// panel y en una notificación de macOS, una sola vez por episodio. Se alimenta solo: envuelve el fetch que
// usan todas las llamadas a Gemini (resúmenes, transcripciones, imágenes y videos).
export const HOST_GEMINI = 'generativelanguage.googleapis.com';

export const TEXTO_AVISO = 'Gemini no acepta más peticiones: se agotó el saldo o el límite de uso de su proyecto. Súbelo en https://aistudio.google.com/spend o cambia la clave; mientras tanto Gemini no transcribe ni describe imágenes, y solo hay resúmenes si tienes otro proveedor. Con una clave de OpenRouter, las imágenes y los resúmenes salen por ahí.';

export const TEXTO_AVISO_CON_RESPALDO = 'Gemini llegó a su límite, pero OpenRouter está de respaldo: las imágenes y los resúmenes salen por ahí. Los resúmenes de video siguen necesitando Gemini (límite en https://aistudio.google.com/spend).';

export function crearEstadoGemini({ avisar = () => {} } = {}) {
  let sinSaldo = false;
  return {
    sinSaldo: () => sinSaldo,
    envolver: (fetchFn = fetch) => async (url, opciones) => {
      const res = await fetchFn(url, opciones);
      if (String(url).includes(HOST_GEMINI)) {
        if (res.status === 429) {
          if (!sinSaldo) {
            sinSaldo = true;
            try { avisar('Gemini no tiene saldo o llegó a su límite: los resúmenes y las transcripciones fallan hasta que lo subas.'); } catch { /* el aviso es un extra */ }
          }
        } else if (res.ok) {
          sinSaldo = false;
        }
      }
      return res;
    },
  };
}
