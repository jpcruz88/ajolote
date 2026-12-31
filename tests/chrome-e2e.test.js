// Las pruebas de navegador esperan a Chrome preguntándole, no durante un tiempo fijo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { paginaDeChrome } from '../e2e/chrome.mjs';

async function puertoLibre() {
  const s = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

test('espera a que Chrome abra su puerto, aunque tarde', async () => {
  const puerto = await puertoLibre();
  const falso = createServer((req, res) => res.end(JSON.stringify([{ type: 'page', webSocketDebuggerUrl: 'ws://falso' }])));
  const tarde = setTimeout(() => falso.listen(puerto, '127.0.0.1'), 200);
  try {
    assert.equal(await paginaDeChrome(puerto, { pausa: 50 }), 'ws://falso');
  } finally {
    clearTimeout(tarde);
    falso.closeAllConnections();
    falso.close();
  }
});

test('si Chrome no llega a abrirlo, lo dice', async () => {
  await assert.rejects(paginaDeChrome(await puertoLibre(), { intentos: 3, pausa: 10 }), /Chrome no abrió/);
});
