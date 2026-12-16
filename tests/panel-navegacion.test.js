import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagina, paginaChat } from '../src/panel-pagina.js';

const AHORA = new Date(2026, 10, 11, 15, 0, 0);
const iso = new Date(2026, 10, 10, 19, 40).toISOString();
const C = { jid: '55000001@s.whatsapp.net', nombre: 'Ana', esGrupo: false, total: 3, ultimo: iso, primero: iso, hoy: false };

test('en escritorio, elegir un chat cambia solo el detalle: pide la página, cambia el historial y no recarga', () => {
  const html = pagina([C], '1.0.0', '', AHORA);
  assert.match(html, /new DOMParser\(\)/);
  assert.match(html, /history\.pushState/);
  assert.match(html, /addEventListener\('popstate'/);
  assert.match(html, /min-width: 900px/);
});

test('con tecla modificadora, botón central o en móvil el enlace funciona como siempre', () => {
  const html = pagina([C], '1.0.0', '', AHORA);
  assert.match(html, /e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey/);
  assert.match(html, /e\.button !== 0/);
});

test('si falla la carga suave se navega de la forma normal', () => {
  const html = pagina([C], '1.0.0', '', AHORA);
  assert.match(html, /window\.location\.href = url/);
});

test('la lógica del chat se puede volver a iniciar tras cambiar el detalle, desde la pantalla de inicio también', () => {
  for (const html of [pagina([C], '1.0.0', '', AHORA), paginaChat(C, '1.0.0', AHORA, [C])]) {
    assert.match(html, /window\.iniciarChat = /);
  }
  const chat = paginaChat(C, '1.0.0', AHORA, [C]);
  assert.match(chat, /if \(document\.getElementById\('form-resumen'\)\) window\.iniciarChat\(\)/);
});
