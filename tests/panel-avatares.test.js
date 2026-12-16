import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagina, paginaChat } from '../src/panel-pagina.js';

const AHORA = new Date(2026, 10, 11, 15, 0, 0);
const iso = new Date(2026, 10, 10, 19, 40).toISOString();
const PERSONA = { jid: '55000001@s.whatsapp.net', nombre: 'Ana', esGrupo: false, total: 3, ultimo: iso, primero: iso };
const GRUPO = { jid: '120363000000000001@g.us', nombre: 'Equipo', esGrupo: true, total: 9, ultimo: iso, primero: iso };
const INSTAGRAM = { jid: 'ig:usuario', nombre: 'Insta', esGrupo: false, total: 1, ultimo: iso, primero: iso };

test('la lista muestra la foto de perfil de personas y grupos y conserva la inicial o el icono de respaldo', () => {
  const html = pagina([PERSONA, GRUPO], '1.0.0', '', AHORA);
  assert.match(html, /<img class="foto-perfil" src="\/avatar\?chat=55000001%40s\.whatsapp\.net" alt="" loading="lazy" width="48" height="48">/);
  assert.match(html, /<img class="foto-perfil" src="\/avatar\?chat=120363000000000001%40g\.us"/);
  assert.match(html, />A<\/span>|>A<img|A<img/, 'la inicial sigue debajo, por si no hay foto');
});

test('los chats de Instagram no piden foto a WhatsApp', () => {
  const html = pagina([INSTAGRAM], '1.0.0', '', AHORA);
  assert.ok(!html.includes('/avatar?chat=ig'));
});

test('la cabecera del detalle de chat también lleva la foto', () => {
  const html = paginaChat({ ...PERSONA, hoy: false }, '1.0.0', AHORA, [PERSONA]);
  assert.match(html, /<header class="det-barra">[\s\S]*<img class="foto-perfil" src="\/avatar\?chat=55000001%40s\.whatsapp\.net"/);
});

test('si la foto no carga se quita y queda la inicial', () => {
  const html = pagina([PERSONA], '1.0.0', '', AHORA);
  assert.match(html, /img\.foto-perfil/);
  assert.match(html, /addEventListener\('error'[\s\S]*true\)/);
});
