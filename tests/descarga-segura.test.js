import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { esPrivada, descargar } from '../src/descarga-segura.js';

test('reconoce las direcciones que no son de internet', () => {
  for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.255.255', '192.168.0.26', '100.64.0.1', '100.127.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:192.168.0.1', '::ffff:c0a8:1', '64:ff9b::a00:1', '2002:c0a8:1::1']) {
    assert.equal(esPrivada(ip), true, ip);
  }
  for (const ip of ['93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:93.184.216.34']) assert.equal(esPrivada(ip), false, ip);
  assert.equal(esPrivada('no es ip'), true);
});

const publico = async () => [{ address: '93.184.216.34', family: 4 }];
const respuesta = (estado, cabeceras, cuerpo = '') => Object.assign(Readable.from(cuerpo ? [Buffer.from(cuerpo)] : []), { statusCode: estado, headers: cabeceras });

test('descarga una página y conecta a la IP ya comprobada', async () => {
  let visto;
  const pedir = async (url, opciones) => { visto = { url: url.href, ip: opciones.ip.address }; return respuesta(200, { 'content-type': 'text/html' }, '<p>hola</p>'); };
  const r = await descargar('https://ejemplo.test/a', { resolver: publico, pedir });
  assert.deepEqual(r, { url: 'https://ejemplo.test/a', tipo: 'text/html', texto: '<p>hola</p>' });
  assert.deepEqual(visto, { url: 'https://ejemplo.test/a', ip: '93.184.216.34' });
});

test('rechaza lo que no sea http(s), otros puertos y direcciones privadas sin pedir nada', async () => {
  let pedidos = 0;
  const pedir = async () => { pedidos++; return respuesta(200, {}); };
  for (const url of ['file:///etc/passwd', 'https://ejemplo.test:8080/a', 'http://127.0.0.1/a', 'http://2130706433/a', 'http://[::1]/a', 'http://192.168.0.26/']) {
    await assert.rejects(descargar(url, { resolver: publico, pedir }), (e) => e.definitivo === true, url);
  }
  await assert.rejects(descargar('https://trampa.test/', { resolver: async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }], pedir }), /red local/);
  assert.equal(pedidos, 0);
});

test('cada redirección se vuelve a comprobar y hay un máximo', async () => {
  await assert.rejects(descargar('https://ejemplo.test/a', { resolver: publico, pedir: async () => respuesta(302, { location: 'http://192.168.1.1/' }) }), /red local/);
  let n = 0;
  await assert.rejects(descargar('https://ejemplo.test/a', { resolver: publico, pedir: async () => respuesta(301, { location: `/${++n}` }) }), /redirec/);
  assert.equal(n, 6);
});

test('los errores dicen si vale la pena reintentar y el tamaño tiene tope', async () => {
  const con = (estado) => descargar('https://ejemplo.test/a', { resolver: publico, pedir: async () => respuesta(estado, {}) });
  await assert.rejects(con(404), (e) => e.definitivo === true);
  await assert.rejects(con(403), (e) => e.definitivo === true);
  await assert.rejects(con(429), (e) => !e.definitivo);
  await assert.rejects(con(503), (e) => !e.definitivo);
  const grande = await descargar('https://ejemplo.test/a', { resolver: publico, maxBytes: 10, pedir: async () => respuesta(200, { 'content-type': 'text/plain' }, 'x'.repeat(100)) });
  assert.equal(grande.texto.length, 10);
});
