import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync, crc32 } from 'node:zlib';
import { crearZip } from '../src/zip.js';

// Lector mínimo del directorio central: comprueba que el archivo es un zip válido sin depender de `unzip`.
function leerZip(buf) {
  const fin = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(fin >= 0, 'tiene fin de directorio central');
  const total = buf.readUInt16LE(fin + 10);
  let pos = buf.readUInt32LE(fin + 16);
  const salida = new Map();
  for (let i = 0; i < total; i += 1) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50);
    const metodo = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const tamComp = buf.readUInt32LE(pos + 20);
    const tam = buf.readUInt32LE(pos + 24);
    const lonNombre = buf.readUInt16LE(pos + 28);
    const lonExtra = buf.readUInt16LE(pos + 30);
    const lonCom = buf.readUInt16LE(pos + 32);
    const local = buf.readUInt32LE(pos + 42);
    const nombre = buf.toString('utf8', pos + 46, pos + 46 + lonNombre);
    const datosIni = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const crudos = buf.subarray(datosIni, datosIni + tamComp);
    const datos = metodo === 8 ? inflateRawSync(crudos) : crudos;
    assert.equal(datos.length, tam, nombre);
    assert.equal(crc32(datos), crc, `crc de ${nombre}`);
    salida.set(nombre, datos);
    pos += 46 + lonNombre + lonExtra + lonCom;
  }
  return salida;
}

test('el zip guarda texto comprimido y binarios tal cual, con nombres en UTF-8', () => {
  const binario = Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3]);
  const zip = crearZip([
    { nombre: 'LEEME.md', datos: Buffer.from('# Hola ñandú\n'.repeat(50)) },
    { nombre: 'imagenes/foto-1.jpg', datos: binario, comprimir: false },
    { nombre: 'vacío.txt', datos: Buffer.alloc(0) },
  ]);
  const dentro = leerZip(zip);
  assert.deepEqual([...dentro.keys()], ['LEEME.md', 'imagenes/foto-1.jpg', 'vacío.txt']);
  assert.equal(dentro.get('LEEME.md').toString(), '# Hola ñandú\n'.repeat(50));
  assert.deepEqual(dentro.get('imagenes/foto-1.jpg'), binario);
  assert.equal(dentro.get('vacío.txt').length, 0);
  assert.ok(zip.length < 13 * 50, 'el texto repetido se comprimió');
});

test('rechaza nombres con rutas peligrosas', () => {
  for (const nombre of ['../x', '/abs', 'a/../b', 'a\\b', '']) {
    assert.throws(() => crearZip([{ nombre, datos: Buffer.from('x') }]), /nombre/, nombre);
  }
});
