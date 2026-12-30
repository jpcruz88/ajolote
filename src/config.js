// Lee y valida la configuración del entorno. Los errores nombran la variable.
// Nunca imprime ni devuelve en errores los valores de las claves.
const lista = (v) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function leerConfig(env = process.env) {
  for (const nombre of [
    'SECRETO_WEBHOOK',
    'EVOLUTION_API_URL',
    'EVOLUTION_API_KEY',
    'EVOLUTION_INSTANCE',
  ]) {
    if (!env[nombre]) throw new Error(`Define ${nombre}`);
  }
  const puerto = Number(env.PUERTO ?? 3100);
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error('PUERTO debe ser un entero entre 1 y 65535');
  }
  if (Boolean(env.CF_ACCESS_EQUIPO) !== Boolean(env.CF_ACCESS_AUD)) {
    throw new Error(`Define ${env.CF_ACCESS_EQUIPO ? 'CF_ACCESS_AUD' : 'CF_ACCESS_EQUIPO'}`);
  }
  if (env.CF_ACCESS_EQUIPO && !/^[a-z0-9-]+$/i.test(env.CF_ACCESS_EQUIPO)) throw new Error('CF_ACCESS_EQUIPO es solo el nombre del equipo (letras, números y guiones)');
  // Transcripción local de audios con whisper.cpp: opcional, se activa con la ruta del modelo.
  const simultaneos = Number(env.WHISPER_SIMULTANEOS ?? 1);
  if (!Number.isInteger(simultaneos) || simultaneos < 1) throw new Error('WHISPER_SIMULTANEOS debe ser un entero de 1 en adelante');
  return {
    puerto,
    datosDir: env.DATOS_DIR || './datos',
    secreto: env.SECRETO_WEBHOOK,
    geminiKey: env.GEMINI_API_KEY ?? '',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
    // Modelos de cada proveedor de texto. Las claves se ponen en el panel; las del entorno son solo un respaldo.
    ia: {
      gemini: { model: env.GEMINI_MODEL || 'gemini-3.1-flash-lite' },
      deepseek: { model: env.DEEPSEEK_MODEL || 'deepseek-flash' },
      openrouter: { model: env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash' },
    },
    clavesEntorno: { gemini: env.GEMINI_API_KEY ?? '', deepseek: env.DEEPSEEK_API_KEY ?? '', openrouter: env.OPENROUTER_API_KEY ?? '' },
    panelHosts: lista(env.PANEL_HOSTS),
    access: env.CF_ACCESS_EQUIPO ? { equipo: env.CF_ACCESS_EQUIPO, aud: env.CF_ACCESS_AUD } : null,
    // La cookie de Instagram es opcional (sirve para bajar videos). La lectura en vivo de mensajes está apagada
    // salvo INSTAGRAM_LECTURA=1: Instagram ya no la permite por la web.
    instagram: env.INSTAGRAM_COOKIE ? { cookie: env.INSTAGRAM_COOKIE, paginasMax: Number(env.INSTAGRAM_PAGINAS) || 10, enVivo: env.INSTAGRAM_LECTURA === '1' } : null,
    whisper: env.WHISPER_MODEL ? { modelo: env.WHISPER_MODEL, idioma: env.WHISPER_IDIOMA || 'es', simultaneos } : null,
    evolution: {
      url: env.EVOLUTION_API_URL,
      apiKey: env.EVOLUTION_API_KEY,
      instancia: env.EVOLUTION_INSTANCE,
    },
  };
}
