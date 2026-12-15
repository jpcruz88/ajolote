// Dentro del panel de dos columnas la página se carga en un marco: sin «Volver al panel».
export const DETECTAR_MARCO = '<script>if(window.parent!==window)document.documentElement.classList.add("embed")</script>';

// Colores y medidas del panel, el reporte y la conversación: una sola fuente. Verde como único acento sobre
// neutros fríos, como una app de mensajería. Claro y oscuro siguen al sistema.
export const TOKENS = `
:root{color-scheme:light dark;--bg:#f0f2f5;--fondo-chat:#e6ebee;--lateral:#fff;--barra:#f0f2f5;--hover:#f5f6f6;--sup:#fff;--sup2:#f0f2f5;--superficie:#fff;--superficie-2:#f0f2f5;--texto:#111b21;--suave:#54656f;--borde:#e9edef;--acento:#008069;--acento-hover:#006c58;--sobre-acento:#fff;--acento-suave:#d9fdd3;--chip-bg:#d9fdd3;--chip-fg:#0a5c49;--avatar-bg:#dfe5e7;--avatar-fg:#54656f;--pastilla-dia:#fff;--aviso:#fff3cd;--sobre-aviso:#7a5b00;--error:#b3261e;--error-suave:#fde8e6;--radio:12px;--radio-s:10px;--t0:#9a3412;--t1:#1d4ed8;--t2:#7e22ce;--t3:#15803d;--t4:#be123c}
@media (prefers-color-scheme:dark){:root{--bg:#0b141a;--fondo-chat:#0b141a;--lateral:#111b21;--barra:#202c33;--hover:#182229;--sup:#202c33;--sup2:#2a3942;--superficie:#202c33;--superficie-2:#2a3942;--texto:#e9edef;--suave:#8696a0;--borde:#222d34;--acento:#00a884;--acento-hover:#06cf9c;--sobre-acento:#111b21;--acento-suave:#005c4b;--chip-bg:#103529;--chip-fg:#5fd9a5;--avatar-bg:#3b4a54;--avatar-fg:#d1d7db;--pastilla-dia:#182229;--aviso:#3b3210;--sobre-aviso:#f5d77a;--error:#ff9a90;--error-suave:#3a1c19;--t0:#fdba74;--t1:#93c5fd;--t2:#d8b4fe;--t3:#86efac;--t4:#fda4af}}
`;

// Base visual compartida por el reporte y la conversación: tipografía, foco y el enlace de vuelta.
export const BASE_CSS = TOKENS + `
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--texto);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;accent-color:var(--acento)}
::selection{background:var(--chip-bg);color:var(--texto)}
:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
.pagina{max-width:44rem;margin:0 auto;padding:0 0 40px}
.volver{display:inline-flex;align-items:center;gap:6px;min-height:56px;padding:0 16px;color:var(--acento);text-decoration:none;font-weight:600;font-size:.95rem}
.volver:hover{color:var(--acento-hover)}
.volver svg{width:20px;height:20px}
.embed .volver{display:none}
.embed .pagina{padding-top:8px}
.pie{margin:24px 16px 0;color:var(--suave);font-size:.85rem}
.acciones{margin:14px 0 0}
.boton-enlace{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border:1px solid var(--acento);border-radius:999px;background:transparent;color:var(--acento);font-weight:650;text-decoration:none}
.boton-enlace:hover{background:var(--chip-bg)}
.boton-enlace svg{width:18px;height:18px}
`;

// Solo los colores: se inyectan en los reportes ya guardados para que también estrenen la paleta.
export const PALETA_CSS = TOKENS + '.embed .volver{display:none}\n.cita{background:var(--aviso)!important;color:var(--sobre-aviso)!important}\n';

export const FLECHA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
export const ICONO_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12h5"/></svg>';
export const ICONO_IMAGEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L8 19.5"/></svg>';
export const ICONO_AUDIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/></svg>';
export const ICONO_BUSCAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
