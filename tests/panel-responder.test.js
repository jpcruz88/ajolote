// Responder y aprobar borradores desde el panel. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearPanel } from '../src/panel.js';
import { crearServidorHttp } from '../src/servidor.js';

const A = '55000001@s.whatsapp.net';
const IG = 'ig:abc';
const AHORA = new Date(2026, 10, 11, 15, 0, 0);
const CHATS = [A, IG].map((chat) => ({ chat, total: 2, primero: '2026-11-10T12:00:00.000Z', ultimo: '2026-11-11T12:00:00.000Z', esGrupo: false }));
const BORRADOR = { id: 'b-1', chat: A, texto: 'va <mañana>', motivo: 'pregunta "cuándo"', autor: 'agente' };

function montar({ pendientes = [BORRADOR], falla } = {}) {
  const hechos = [];
  const marcados = new Set();
  const panel = crearPanel({
    almacen: { resumenChats: async () => CHATS, formas: async (c) => [c], leer: async () => [{ id: 'm1', fecha: '2026-11-11T12:00:00.000Z', nombre: 'Ana', propio: false, tipo: 'texto', texto: '¿cuándo <sale>?' }], ocultar: async () => {} },
    evolution: { listarChats: async () => [{ jid: A, nombre: 'Ana' }] },
    ahora: () => AHORA,
    borradores: { pendientes: async () => pendientes, porChat: async (c) => pendientes.find((b) => [c].flat().includes(b.chat)) ?? null, descartar: async (id) => hechos.push(['descartar', id]), descartarDe: async (c) => hechos.push(['descartarDe', c]) },
    envio: { enviar: async (x) => { if (falla) throw falla; hechos.push(['enviar', x]); return { chat: A }; } },
    marcasAgente: { leer: async () => marcados, marcar: async (c, v) => { hechos.push(['marca', c, v]); if (v) marcados.add(c); else marcados.delete(c); } },
  });
  const pedir = (metodo, ruta, { cuerpo, consulta = '' } = {}) => panel({ metodo, ruta, cuerpo, consulta });
  return { pedir, hechos, marcados };
}
const chat = (jid) => ({ consulta: `chat=${encodeURIComponent(jid)}` });

test('la pantalla del chat trae la caja para responder, el borrador escapado y el interruptor del agente', async () => {
  const { pedir } = montar();
  const { html } = await pedir('GET', '/chat', chat(A));
  assert.match(html, /<details class="responder" open>/);
  assert.match(html, /<form class="form-responder" method="post" data-chat="55000001@s\.whatsapp\.net" data-borrador="b-1">/);
  assert.match(html, />va &lt;mañana&gt;<\/textarea>/);
  assert.match(html, /Borrador del agente/);
  assert.match(html, /data-agente="55000001@s\.whatsapp\.net">\s*Visible para el agente/);
  assert.match(html, /href="\/borradores"[^>]*>Borradores \(1\)</);
});

test('sin borrador la caja queda cerrada y vacía; en Instagram no hay caja', async () => {
  const { pedir } = montar({ pendientes: [] });
  const { html } = await pedir('GET', '/chat', chat(A));
  assert.match(html, /<details class="responder">/);
  assert.match(html, /<form class="form-responder" method="post" data-chat="55000001@s\.whatsapp\.net">/);
  const ig = (await pedir('GET', '/chat', chat(IG))).html;
  assert.doesNotMatch(ig, /<form class="form-responder"|data-agente="/);
});

test('la pantalla de borradores muestra los mensajes a los que responde, escapados', async () => {
  const { pedir } = montar();
  const { estado, html } = await pedir('GET', '/borradores');
  assert.equal(estado, 200);
  assert.match(html, /¿cuándo &lt;sale&gt;\?/);
  assert.match(html, /pregunta &quot;cuándo&quot;/);
  assert.match(html, /data-descartar="b-1"/);
  assert.match((await montar({ pendientes: [] }).pedir('GET', '/borradores')).html, /No hay borradores pendientes/);
});

test('un borrador que responde a un mensaje enseña cuál antes de enviarlo', async () => {
  const { html } = await montar({ pendientes: [{ ...BORRADOR, responde: 'm1' }] }).pedir('GET', '/borradores');
  assert.match(html, /Responde a Ana: «¿cuándo &lt;sale&gt;\?»/);
  assert.doesNotMatch((await montar().pedir('GET', '/borradores')).html, /Responde a /);
});

test('enviar, descartar y marcar; los errores llegan con su código', async () => {
  const { pedir, hechos } = montar();
  assert.equal((await pedir('POST', '/enviar', { cuerpo: { id: 'b-1', texto: 'va' } })).estado, 200);
  assert.equal((await pedir('POST', '/borradores/descartar', { cuerpo: { id: 'b-1' } })).estado, 200);
  assert.equal((await pedir('POST', '/agente/marca', { cuerpo: { chat: A, visible: true } })).estado, 200);
  assert.equal((await pedir('POST', '/agente/marca', { cuerpo: { chat: A } })).estado, 400);
  assert.deepEqual(hechos, [['enviar', { id: 'b-1', chat: undefined, texto: 'va', intento: undefined }], ['descartar', 'b-1'], ['marca', A, true]]);
  for (const [marca, codigo] of [['entrada', 400], ['conflicto', 409], ['envio', 502]]) {
    const r = await montar({ falla: Object.assign(new Error('x'), { [marca]: true }) }).pedir('POST', '/enviar', { cuerpo: { id: 'b-1', texto: 'va' } });
    assert.deepEqual([r.estado, r.cuerpo.error], [codigo, 'x']);
  }
});

test('ocultar un chat le quita la vista al agente y descarta su borrador', async () => {
  const { pedir, hechos } = montar();
  await pedir('POST', '/chat/fuera', { cuerpo: { chat: A, accion: 'ocultar' } });
  assert.deepEqual(hechos, [['marca', A, false], ['descartarDe', [A]]]);
});

test('las páginas no se pueden meter en un marco de otro sitio', async () => {
  const s = crearServidorHttp({ manejar: async () => ({ estado: 200, html: '<p></p>' }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/`);
    assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'self'");
  } finally { s.close(); }
});
