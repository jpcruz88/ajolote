import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearVigilante } from '../src/vigilante.js';

// Sesión zombi: Evolution dice 'open' pero el socket con WhatsApp está cerrado y no llega nada.
function armar({ estado = 'open', muerto = true } = {}) {
  const mundo = { estado, muerto, hora: 0, reinicios: 0, avisos: [] };
  mundo.revisar = crearVigilante({
    evolution: {
      async estadoConexion() {
        if (mundo.estado === null) throw new Error('Evolution no responde');
        return mundo.estado;
      },
      async marcarNoDisponible() {
        if (mundo.muerto) throw new Error('Evolution respondió 500 en /instance/setPresence');
      },
    },
    reiniciar: async () => { mundo.reinicios += 1; },
    avisar: (texto) => mundo.avisos.push(texto),
    ahora: () => mundo.hora,
  });
  return mundo;
}

test('reinicia Evolution cuando dice "open" pero falla dos veces seguidas', async () => {
  const m = armar();
  await m.revisar();
  assert.equal(m.reinicios, 0);
  await m.revisar();
  assert.equal(m.reinicios, 1);
  assert.equal(m.avisos.length, 1);
});

test('un fallo suelto no reinicia', async () => {
  const m = armar();
  await m.revisar();
  m.muerto = false;
  await m.revisar();
  m.muerto = true;
  await m.revisar();
  assert.equal(m.reinicios, 0);
});

test('reinicia Evolution si se queda en "connecting" dos revisiones seguidas', async () => {
  const m = armar({ estado: 'connecting' });
  await m.revisar();
  assert.equal(m.reinicios, 0, 'una reconexión breve es normal');
  await m.revisar();
  assert.equal(m.reinicios, 1);
});

test('con la sesión cerrada o sin respuesta de Evolution no reinicia', async () => {
  for (const estado of ['close', null]) {
    const m = armar({ estado });
    await m.revisar();
    await m.revisar();
    await m.revisar();
    assert.equal(m.reinicios, 0, String(estado));
  }
});

test('no reinicia más de una vez por hora', async () => {
  const m = armar();
  for (let i = 0; i < 6; i++) await m.revisar();
  assert.equal(m.reinicios, 1);
  m.hora = 60 * 60 * 1000;
  await m.revisar();
  await m.revisar();
  assert.equal(m.reinicios, 2);
});

test('si el reinicio falla, avisa y no revienta', async () => {
  const avisos = [];
  const revisar = crearVigilante({
    evolution: { estadoConexion: async () => 'open', marcarNoDisponible: async () => { throw new Error('x'); } },
    reiniciar: async () => { throw new Error('no hay docker'); },
    avisar: (t) => avisos.push(t),
  });
  await revisar();
  await revisar();
  assert.match(avisos[0], /no se pudo reiniciar/);
});
