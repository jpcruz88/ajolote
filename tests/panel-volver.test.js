import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { paginaOcultos } from '../src/panel-pagina.js';

const guion = await readFile(new URL('../src/web/panel-lista.js', import.meta.url), 'utf8');

// El script de la lista con un documento mínimo: basta para pulsar un botón y ver qué hace.
async function pulsar(dataset) {
  const manejadores = [];
  const estado = { textContent: '' };
  const boton = { dataset, disabled: false, parentNode: { querySelector: () => estado } };
  const location = { href: '/ocultos' };
  const peticiones = [];
  vm.runInNewContext(guion, {
    window: {},
    location,
    addEventListener: () => {},
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (_tipo, f) => manejadores.push(f),
    },
    fetch: async (url, opciones) => { peticiones.push([url, JSON.parse(opciones.body)]); return { ok: true }; },
  });
  for (const f of manejadores) await f({ target: { closest: () => boton } });
  return { location, estado, boton, peticiones };
}

test('volver a mostrar un chat oculto lleva a ese chat', async () => {
  const r = await pulsar({ fuera: 'volver', chat: '55000001@s.whatsapp.net', estado: 'oculto' });
  assert.equal(r.location.href, '/chat?chat=55000001%40s.whatsapp.net');
});

test('volver a permitir un chat eliminado avisa que no habrá mensajes hasta que llegue uno', async () => {
  const r = await pulsar({ fuera: 'volver', chat: '55000001@s.whatsapp.net', estado: 'eliminado' });
  assert.equal(r.location.href, '/ocultos');
  assert.match(r.estado.textContent, /aparecerá en la lista cuando llegue un mensaje nuevo/);
  assert.equal(r.boton.disabled, true);
});

test('cada botón de volver dice si el chat estaba oculto o eliminado', () => {
  const html = paginaOcultos([], [
    { chat: '55000001@s.whatsapp.net', nombre: 'A', estado: 'oculto' },
    { chat: '55000002@s.whatsapp.net', nombre: 'B', estado: 'eliminado' },
  ], '0.0.0');
  assert.match(html, /data-estado="oculto"[^>]*>Volver a mostrar/);
  assert.match(html, /data-estado="eliminado"[^>]*>Volver a permitir/);
});
