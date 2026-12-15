import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etiquetaActual, decidir, cambiarEtiqueta, actualizar } from '../src/actualizar-evolution.js';

const COMPOSE = 'services:\n  evolution-api:\n    image: evoapicloud/evolution-api:v2.3.7\n    restart: unless-stopped\n  pg:\n    image: postgres:16-alpine\n';

test('etiquetaActual lee la versión de la imagen de Evolution y no la de postgres', () => {
  assert.equal(etiquetaActual(COMPOSE), '2.3.7');
  assert.equal(etiquetaActual('image: postgres:16-alpine'), null);
});

test('decidir: al día, parche automático o cambio mayor/menor a mano', () => {
  assert.equal(decidir('2.3.7', '2.3.7'), 'al-dia');
  assert.equal(decidir('2.3.8', '2.3.7'), 'al-dia');
  assert.equal(decidir('2.3.7', '2.3.8'), 'parche');
  assert.equal(decidir('2.3.9', '2.3.10'), 'parche');
  assert.equal(decidir('2.3.7', '2.4.0'), 'manual');
  assert.equal(decidir('2.3.7', '3.0.0'), 'manual');
  assert.equal(decidir('2.3.7', '2.4.0-rc1'), 'al-dia');
  assert.equal(decidir('2.3.7', 'basura'), 'al-dia');
});

test('cambiarEtiqueta solo toca la imagen de Evolution', () => {
  const nuevo = cambiarEtiqueta(COMPOSE, '2.3.8');
  assert.match(nuevo, /evoapicloud\/evolution-api:v2\.3\.8\n/);
  assert.match(nuevo, /postgres:16-alpine/);
  assert.equal(nuevo.replace('v2.3.8', 'v2.3.7'), COMPOSE);
});

function montar({ ultima = '2.3.8', imagen = true, listo = true, falla = null } = {}) {
  const e = { compose: COMPOSE, escrituras: [], comandos: [], avisos: [] };
  e.deps = {
    leerCompose: async () => e.compose,
    escribirCompose: async (t) => { e.compose = t; e.escrituras.push(t); },
    ultimaVersion: async () => ultima,
    existeImagen: async () => imagen,
    ejecutar: async (args) => { e.comandos.push(args.join(' ')); if (falla && args[0] === falla) throw new Error('docker falló'); },
    esperarListo: async () => listo,
    avisar: (t) => e.avisos.push(t),
  };
  return e;
}

test('al día: no toca nada', async () => {
  const e = montar({ ultima: '2.3.7' });
  assert.equal(await actualizar(e.deps), 'al-dia');
  assert.deepEqual(e.comandos, []);
  assert.equal(e.escrituras.length, 0);
});

test('parche nuevo: cambia el compose, baja la imagen, recrea Evolution y espera a que responda', async () => {
  const e = montar();
  assert.equal(await actualizar(e.deps), 'actualizado');
  assert.match(e.compose, /v2\.3\.8/);
  assert.deepEqual(e.comandos, ['pull evolution-api', 'up -d evolution-api']);
  assert.deepEqual(e.avisos, []);
});

test('si Evolution no responde tras actualizar, vuelve a la versión anterior y avisa', async () => {
  const e = montar({ listo: false });
  assert.equal(await actualizar(e.deps), 'revertido');
  assert.equal(e.compose, COMPOSE);
  assert.deepEqual(e.comandos, ['pull evolution-api', 'up -d evolution-api', 'up -d evolution-api']);
  assert.equal(e.avisos.length, 1);
  assert.match(e.avisos[0], /2\.3\.8/);
});

test('si docker falla al bajar la imagen, vuelve a la versión anterior y avisa', async () => {
  const e = montar({ falla: 'pull' });
  assert.equal(await actualizar(e.deps), 'revertido');
  assert.equal(e.compose, COMPOSE);
  assert.equal(e.avisos.length, 1);
});

test('sin imagen publicada para esa versión: no cambia nada y reintenta otro día', async () => {
  const e = montar({ imagen: false });
  assert.equal(await actualizar(e.deps), 'sin-imagen');
  assert.equal(e.escrituras.length, 0);
  assert.deepEqual(e.comandos, []);
});

test('versión menor o mayor nueva: solo avisa, no actualiza sola', async () => {
  const e = montar({ ultima: '2.4.0' });
  assert.equal(await actualizar(e.deps), 'manual');
  assert.equal(e.escrituras.length, 0);
  assert.equal(e.avisos.length, 1);
  assert.match(e.avisos[0], /2\.4\.0/);
});
