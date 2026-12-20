// Dentro del panel de dos columnas la página se carga en un marco: sin «Volver al panel».
import { recurso } from './recursos.js';

export const DETECTAR_MARCO = '<script>if(window.parent!==window)document.documentElement.classList.add("embed")</script>';

// Colores y medidas del panel, el reporte y la conversación: una sola fuente. Verde como único acento sobre
// neutros fríos, como una app de mensajería. Claro y oscuro siguen al sistema.
export const TOKENS = recurso('tokens.css');

// Base visual compartida por el reporte y la conversación: tipografía, foco y el enlace de vuelta.
export const BASE_CSS = TOKENS + recurso('base.css');

// Solo los colores: se inyectan en los reportes ya guardados para que también estrenen la paleta.
export const PALETA_CSS = TOKENS + '.embed .volver{display:none}\n.cita{background:var(--aviso)!important;color:var(--sobre-aviso)!important}\n';

export const FLECHA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
export const ICONO_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12h5"/></svg>';
export const ICONO_IMAGEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L8 19.5"/></svg>';
export const ICONO_AUDIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/></svg>';
export const ICONO_BUSCAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
