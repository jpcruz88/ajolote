import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagina, paginaChat } from '../src/panel-pagina.js';

const AHORA = new Date(2026, 10, 11, 15, 0, 0);
const iso = new Date(2026, 10, 10, 19, 40).toISOString();
const C = { jid: '55000001@s.whatsapp.net', nombre: 'Ana', esGrupo: false, total: 3, ultimo: iso, primero: iso, hoy: false };

test('al generar, el panel consulta el avance y lo muestra por pasos con tiempo transcurrido', () => {
  for (const html of [pagina([C], '1.0.0', '', AHORA), paginaChat(C, '1.0.0', AHORA, [C])]) {
    assert.match(html, /\/resumen\/estado\?/, 'consulta el estado de la generación');
    for (const fase of ['cargando', 'transcribiendo', 'resumiendo', 'guardando']) assert.ok(html.includes(`'${fase}'`), fase);
    assert.match(html, /Transcribir los audios y describir las imágenes/);
    assert.match(html, /Resumir con IA/);
    assert.match(html, /aria-current/, 'el paso activo se marca para lectores de pantalla');
    assert.match(html, /clearInterval/, 'deja de consultar al terminar');
  }
});

test('el avance tiene estilos para pasos hechos, activo y pendientes, sin animación con movimiento reducido', () => {
  const html = pagina([C], '1.0.0', '', AHORA);
  assert.match(html, /\.pasos li\.hecho/);
  assert.match(html, /\.pasos li\.activo/);
  assert.match(html, /prefers-reduced-motion: reduce[\s\S]*\.pasos/);
});
