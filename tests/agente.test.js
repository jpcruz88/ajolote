import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { compactarConversacion, hiloDe, markdownAgente, markdownConversacion, crearPaquete } from '../src/agente.js';

const loc = (h, m) => new Date(2026, 10, 9, h, m).toISOString();
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);

function mensajes(n = 20) {
  return Array.from({ length: n }, (_, i) => ({
    id: `M${i}`, fecha: loc(9, i), propio: i % 5 === 4, nombre: i % 5 === 4 ? 'Yo' : 'Pedro Muñoz',
    tipo: 'texto', texto: `mensaje ${i}`, chat: 'x',
  }));
}
const almacenCon = (archivos = {}) => ({
  localizarMedio: async ({ mediaId }) => (archivos[mediaId] ? { ruta: `/ruta/${mediaId}`, mimetype: 'image/jpeg' } : null),
  leerArchivo: async (mediaId) => archivos[mediaId],
});

test('hiloDe toma los mensajes de alrededor y respeta los bordes', () => {
  const c = mensajes(20).map((m) => ({ id: m.id }));
  assert.deepEqual(hiloDe(c, 'M10', { antes: 2, despues: 1 }).map((m) => m.id), ['M8', 'M9', 'M10', 'M11']);
  assert.deepEqual(hiloDe(c, 'M0', { antes: 3, despues: 1 }).map((m) => m.id), ['M0', 'M1']);
  assert.deepEqual(hiloDe(c, 'M19', { antes: 1, despues: 4 }).map((m) => m.id), ['M18', 'M19']);
  assert.deepEqual(hiloDe(c, 'NOEXISTE'), []);
  assert.deepEqual(hiloDe(c, ''), []);
});

test('compactarConversacion deja lo necesario y marca si el archivo existe', async () => {
  const ms = [
    { id: 'a', fecha: loc(9, 0), propio: false, nombre: 'Pedro', tipo: 'texto', texto: 'hola', chat: 'x' },
    { id: 'b', fecha: loc(9, 1), propio: true, nombre: 'Yo', tipo: 'imagen', texto: 'mira', textoMedia: 'Captura de un error', mediaId: 'IMG1', mimetype: 'image/jpeg', chat: 'x', medio: { url: 'secreto' } },
    { id: 'c', fecha: loc(9, 2), propio: false, nombre: 'Pedro', tipo: 'audio', texto: '', textoMedia: 'transcripción', mediaId: 'AUD1', mimetype: 'audio/ogg', chat: 'x' },
    { id: 'd', fecha: loc(9, 3), propio: false, nombre: 'Pedro', tipo: 'imagen', texto: null, mediaId: 'IMG2', mimetype: 'image/jpeg', chat: 'x' },
  ];
  const c = await compactarConversacion(ms, almacenCon({ IMG1: JPG }));
  assert.equal(c.length, 4);
  assert.deepEqual(Object.keys(c[0]).sort(), ['fecha', 'id', 'propio', 'quien', 'texto', 'tipo'].sort());
  assert.equal(c[1].quien, 'Yo');
  assert.equal(c[1].textoMedia, 'Captura de un error');
  assert.equal(c[1].mediaId, 'IMG1');
  assert.equal(c[1].archivo, true);
  assert.equal(c[3].archivo, false);
  assert.ok(!JSON.stringify(c).includes('secreto'), 'no copia datos internos del mensaje');
});

const conv = async () => compactarConversacion([
  ...mensajes(6),
  { id: 'IMGM', fecha: loc(9, 6), propio: false, nombre: 'Pedro Muñoz', tipo: 'imagen', texto: 'así quedó', textoMedia: 'Captura de pantalla con el error 500 en el pago', mediaId: 'IMG1', mimetype: 'image/jpeg', chat: 'x' },
  ...mensajes(10).slice(7).map((m, i) => ({ ...m, id: `P${i}`, texto: `después ${i}` })),
], almacenCon({ IMG1: JPG }));

const datos = async () => ({
  nombre: 'Pedro Muñoz', desde: loc(0, 0), hasta: loc(23, 59), creado: loc(12, 0),
  resumen: {
    panorama: 'Pedro pidió revisar el pago.',
    tareas: [{ tarea: 'Corregir el error 500 del pago', contexto: 'Falla desde el lunes en producción.', requisitos: ['Probar con tarjeta de prueba 4242', 'Subir el parche a la rama pagos'], plazo: 'hoy antes de las 5', entregable: 'Parche en la rama pagos', mensaje: 'así quedó', mensajeId: 'IMGM', quien: 'Pedro Muñoz', cuando: '[2026-11-09 09:06]' }],
    temas: [{ titulo: 'Facturación', detalle: 'Se acordó emitir facturas el día 15.', cuando: '[2026-11-09 09:02]', mensajeId: 'M2' }],
    personal: [{ titulo: 'Cena familiar', detalle: 'Algo personal.', cuando: '', mensajeId: '' }],
  },
  conversacion: await conv(),
});

test('el markdown para el agente trae contexto, requisitos, mensaje original, hilo y evidencia', async () => {
  const md = markdownAgente(await datos(), { imagenes: { IMG1: 'imagenes/2026-11-09-0906-IMG1.jpg' } });
  assert.match(md, /^# Resumen de trabajo: Pedro Muñoz/);
  assert.match(md, /Pedro pidió revisar el pago\./);
  assert.match(md, /### 1\. Corregir el error 500 del pago/);
  assert.match(md, /Pedida por:\*\* Pedro Muñoz/);
  assert.match(md, /Plazo:\*\* hoy antes de las 5/);
  assert.match(md, /Entregable:\*\* Parche en la rama pagos/);
  assert.match(md, /Falla desde el lunes en producción\./);
  assert.match(md, /- Probar con tarjeta de prueba 4242/);
  assert.match(md, /\[2026-11-09 09:06\] Pedro Muñoz: (\[imagen[^\]]*\] )?así quedó/);
  assert.match(md, /mensaje 3/, 'trae mensajes de antes del pedido');
  assert.match(md, /después 0/, 'y de después');
  assert.match(md, /imagenes\/2026-11-09-0906-IMG1\.jpg/);
  assert.match(md, /Captura de pantalla con el error 500 en el pago/);
  assert.match(md, /Facturación/);
});

test('el markdown para el agente no incluye los temas personales', async () => {
  const md = markdownAgente(await datos(), {});
  assert.ok(!md.includes('Cena familiar'));
  assert.ok(!md.toLowerCase().includes('personal'));
});

test('sin imágenes en el paquete (solo texto) no promete archivos pero deja la descripción', async () => {
  const md = markdownAgente(await datos(), {});
  assert.ok(!md.includes('imagenes/'));
  assert.match(md, /Captura de pantalla con el error 500 en el pago/);
  assert.match(md, /imagen no incluida en este texto/i);
});

test('el markdown de la conversación lleva todo el periodo en orden, con audios e imágenes descritos', async () => {
  const md = markdownConversacion(await datos(), { imagenes: { IMG1: 'imagenes/x.jpg' } });
  assert.ok(md.indexOf('mensaje 0') < md.indexOf('después 0'));
  assert.match(md, /\[2026-11-09 09:06\] Pedro Muñoz: \[imagen: imagenes\/x\.jpg\] así quedó/);
  assert.match(md, /descripción de la imagen: Captura de pantalla/);
});

function leer(zip) {
  const fin = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const total = zip.readUInt16LE(fin + 10);
  let pos = zip.readUInt32LE(fin + 16);
  const salida = new Map();
  for (let i = 0; i < total; i += 1) {
    const metodo = zip.readUInt16LE(pos + 10); const tc = zip.readUInt32LE(pos + 20);
    const ln = zip.readUInt16LE(pos + 28); const le = zip.readUInt16LE(pos + 30); const lc = zip.readUInt16LE(pos + 32);
    const local = zip.readUInt32LE(pos + 42);
    const nombre = zip.toString('utf8', pos + 46, pos + 46 + ln);
    const ini = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const crudo = zip.subarray(ini, ini + tc);
    salida.set(nombre, metodo === 8 ? inflateRawSync(crudo) : crudo);
    pos += 46 + ln + le + lc;
  }
  return salida;
}

test('el paquete trae LEEME, resumen, conversación y las imágenes que existen', async () => {
  const zip = await crearPaquete({ datos: await datos(), almacen: almacenCon({ IMG1: JPG }), leerArchivo: async () => JPG });
  const dentro = leer(zip);
  const nombres = [...dentro.keys()];
  assert.ok(nombres.includes('LEEME.md') && nombres.includes('resumen.md') && nombres.includes('conversacion.md'));
  const imagen = nombres.find((n) => n.startsWith('imagenes/'));
  assert.ok(imagen && imagen.endsWith('.jpg'), 'incluye la imagen');
  assert.deepEqual(dentro.get(imagen), JPG);
  assert.match(dentro.get('resumen.md').toString(), new RegExp(imagen.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
  assert.match(dentro.get('LEEME.md').toString(), /resumen\.md/);
});

test('el paquete respeta el tope de imágenes y prefiere las citadas en el resumen', async () => {
  const d = await datos();
  d.conversacion.push(
    { id: 'X1', fecha: loc(9, 30), quien: 'Pedro', propio: false, tipo: 'imagen', texto: '', textoMedia: 'otra', mediaId: 'IMG2', mimetype: 'image/jpeg', archivo: true },
    { id: 'X2', fecha: loc(9, 31), quien: 'Pedro', propio: false, tipo: 'imagen', texto: '', textoMedia: 'otra más', mediaId: 'IMG3', mimetype: 'image/jpeg', archivo: true },
  );
  const zip = await crearPaquete({ datos: d, almacen: almacenCon({ IMG1: JPG, IMG2: JPG, IMG3: JPG }), leerArchivo: async () => JPG, topeImagenes: 2 });
  const imgs = [...leer(zip).keys()].filter((n) => n.startsWith('imagenes/'));
  assert.equal(imgs.length, 2);
  assert.ok(imgs.some((n) => n.includes('IMG1')), 'la citada en una tarea entra primero');
});
