import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Almacen } from '../src/almacen.js';
import { TodosLosChats } from '../src/vigilados.js';
import { crearMarcas, crearPreguntar, crearTranscriptorDeMarcados } from '../src/preguntar.js';
import { crearPanel } from '../src/panel.js';

const MARCADO = '55000001@s.whatsapp.net';
const AJENO = '55000002@s.whatsapp.net';
const msg = (chat, id, texto, extra = {}) => ({ id, chat, fecha: `2026-11-09T15:0${id.slice(-1)}:00.000Z`, propio: false, nombre: 'Ana', tipo: 'texto', texto, ...extra });

async function montar() {
  const dir = await mkdtemp(join(tmpdir(), 'preguntar-'));
  const almacen = new Almacen({ dir, vigilados: new TodosLosChats() });
  for (const m of [msg(MARCADO, 'a1', 'hola'), msg(MARCADO, 'a2', 'La cotización quedó en 500 pesos'), msg(AJENO, 'b3', 'cotización secreta')]) await almacen.guardar(m);
  const marcas = crearMarcas({ archivo: join(dir, 'preguntar.json') });
  return { dir, almacen, marcas };
}
// IA de mentira: responde en orden lo que se le programe y guarda lo que recibió.
function iaFalsa(...respuestas) {
  const prompts = [];
  return { prompts, generar: async ({ prompt }) => { prompts.push(prompt); return { texto: JSON.stringify(respuestas.shift()), proveedor: 'gemini', saltados: [] }; } };
}
const conCarpeta = async (fn) => { const m = await montar(); try { await fn(m); } finally { await rm(m.dir, { recursive: true, force: true }); } };

test('sin chats marcados no se consulta a la IA', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  const ia = iaFalsa();
  const r = await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes') })({ pregunta: '¿cuánto?' });
  assert.match(r.respuesta, /Marca al menos un chat/);
  assert.equal(ia.prompts.length, 0);
}));

test('si los resúmenes no bastan busca en los mensajes, solo de los chats marcados, y cita el mensaje', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  await marcas.marcar(MARCADO, true);
  await mkdir(join(dir, 'reportes'));
  await writeFile(join(dir, 'reportes', 'r1.json'), JSON.stringify({ chat: AJENO, desde: '2026-11-09', hasta: '2026-11-09', resumen: { panorama: 'resumen ajeno', tareas: [], temas: [], personal: [] } }));
  const ia = iaFalsa({ suficiente: false, buscar: ['cotizacion'] }, { respuesta: 'Quedó en 500 pesos.', fuentes: ['m2', 'm99'] });
  const r = await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes'), nombrePara: async () => 'Ana' })({ pregunta: '¿en cuánto quedó?', historial: [{ pregunta: 'hola', respuesta: 'dime' }] });
  assert.equal(r.respuesta, 'Quedó en 500 pesos.');
  assert.ok(ia.prompts[1].includes('La cotización quedó en 500 pesos'));
  assert.ok(!ia.prompts.join('').includes('secreta') && !ia.prompts.join('').includes('resumen ajeno'));
  assert.ok(ia.prompts[0].includes('hola') && ia.prompts[0].includes('dime'), 'lleva la conversación previa');
  assert.equal(r.fuentes.length, 1, 'una cita inventada se descarta');
  assert.equal(r.fuentes[0].nombre, 'Ana');
  assert.match(r.fuentes[0].url, /^\/conversacion\?chat=55000001%40s\.whatsapp\.net&desde=2026-11-09&hasta=2026-11-09&msg=a2$/);
}));

test('mezcla resúmenes, coincidencias y lo más reciente, y avisa qué chats están marcados', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  await marcas.marcar(MARCADO, true);
  await mkdir(join(dir, 'reportes'));
  await writeFile(join(dir, 'reportes', 'r1.json'), JSON.stringify({ chat: MARCADO, nombre: 'Ana', desde: '2026-11-09', hasta: '2026-11-09', resumen: { panorama: 'Se cotizó.', tareas: [{ tarea: 'Mandar factura', mensajeId: 'a2', cuando: '[2026-11-09 09:02]' }], temas: [], personal: [] } }));
  const ia = iaFalsa({ buscar: ['factura'] }, { respuesta: 'Pendiente: mandar la factura.', fuentes: ['m1'] });
  const r = await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes'), nombrePara: async () => 'Ana' })({ pregunta: '¿qué debo?' });
  assert.equal(ia.prompts.length, 2, 'siempre busca además de leer los resúmenes');
  assert.ok(ia.prompts[1].includes('Mandar factura') && ia.prompts[1].includes('hola'), 'resumen y mensajes recientes van juntos');
  assert.ok(ia.prompts[1].includes('Chats marcados: Ana'));
  assert.match(ia.prompts[1], /no está entre los chats marcados/);
  assert.doesNotMatch(ia.prompts[1], /breve/i);
  assert.match(ia.prompts[1], /como si se lo contaras/);
  assert.match(ia.prompts[1], /no confirmaciones sueltas/);
  assert.match(ia.prompts[1], /Empieza por la respuesta directa/);
  assert.match(r.fuentes[0].url, /msg=a2$/);
  assert.equal(r.fuentes[0].texto, 'La cotización quedó en 500 pesos');
}));

test('un chat marcado sin nada guardado dice que no lo encontró sin gastar la segunda consulta', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  await marcas.marcar('55000009@s.whatsapp.net', true);
  const ia = iaFalsa({ buscar: ['unicornio'] });
  const r = await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes') })({ pregunta: 'x' });
  assert.match(r.respuesta, /No lo encontré/);
  assert.equal(ia.prompts.length, 1);
}));

test('marcar un chat transcribe en este equipo sus audios guardados, sin Gemini', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  await marcas.marcar(MARCADO, true);
  const ruta = await almacen.guardarMedio({ chat: MARCADO, mediaId: 'AUD4', mimetype: 'audio/ogg', buffer: Buffer.from('x') });
  await almacen.guardar(msg(MARCADO, 'a4', '', { tipo: 'audio', mediaId: 'AUD4', mimetype: 'audio/ogg' }));
  let veces = 0;
  const ponerAlDia = crearTranscriptorDeMarcados({ almacen, marcas, transcribirLocal: async () => { veces += 1; return 'te debo cien'; } });
  await Promise.all([ponerAlDia(), ponerAlDia()]);
  await ponerAlDia();
  assert.equal(veces, 1);
  assert.equal(await readFile(`${ruta}.txt`, 'utf8'), 'te debo cien');
}));

test('el panel marca chats y recibe preguntas', async () => {
  const marcados = new Set();
  let puestas = 0;
  const panel = crearPanel({ almacen: {}, marcas: { marcar: async (c, si) => (si ? marcados.add(c) : marcados.delete(c)) }, conversaciones: { obtener: async () => null, agregar: async ({ respuesta }) => ({ id: 'c1', respuesta }) }, preguntar: async ({ pregunta }) => ({ respuesta: pregunta, fuentes: [] }), alMarcar: () => { puestas += 1; } });
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar/marca', cuerpo: { chat: MARCADO, incluir: true } })).estado, 200);
  assert.ok(marcados.has(MARCADO) && puestas === 1);
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar/marca', cuerpo: {} })).estado, 400);
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar', cuerpo: { pregunta: '  ' } })).estado, 400);
  assert.equal((await panel({ metodo: 'POST', ruta: '/preguntar', cuerpo: { pregunta: 'hola' } })).cuerpo.respuesta, 'hola');
});

test('avisa cada paso real al responder: leer, pensar qué buscar, buscar y redactar', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  await marcas.marcar(MARCADO, true);
  await almacen.guardar(msg(MARCADO, 'a2', 'La cotización quedó en 500 pesos'));
  const ia = iaFalsa({ buscar: ['cotizacion'] }, { respuesta: 'Quedó en 500.', fuentes: [] });
  const pasos = [];
  await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes'), nombrePara: async () => 'Ana' })({ pregunta: '¿en cuánto quedó?', alAvanzar: (etapa, texto) => pasos.push([etapa, texto]) });
  assert.deepEqual(pasos.map((p) => p[0]), [1, 2, 3, 4]);
  assert.ok(pasos.every((p) => typeof p[1] === 'string' && p[1].length > 5));
}));

test('el panel informa del avance de una pregunta con su token y lo olvida al terminar', async () => {
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  const preguntar = async ({ alAvanzar }) => { alAvanzar(2, 'Pensando qué buscar'); await espera; return { respuesta: 'listo', fuentes: [] }; };
  const panel = crearPanel({ almacen: {}, marcas: { marcar: async () => {} }, preguntar, conversaciones: { obtener: async () => null, agregar: async ({ respuesta }) => ({ id: 'c1', respuesta }) } });
  const token = 'tok-prueba-12345';
  const enCurso = panel({ metodo: 'POST', ruta: '/preguntar', cuerpo: { pregunta: 'hola', token } });
  await new Promise((r) => setTimeout(r, 20));
  const a = await panel({ metodo: 'GET', ruta: '/preguntar/progreso', consulta: `token=${token}` });
  assert.deepEqual(a.cuerpo, { etapa: 2, total: 4, texto: 'Pensando qué buscar' });
  soltar();
  assert.equal((await enCurso).cuerpo.respuesta, 'listo');
  assert.equal((await panel({ metodo: 'GET', ruta: '/preguntar/progreso', consulta: `token=${token}` })).cuerpo.etapa, 0);
  assert.equal((await panel({ metodo: 'GET', ruta: '/preguntar/progreso', consulta: 'token=../x' })).estado, 400);
});

const FICHA = { id: 'abc123abc123', enviado: '2026-11-08T12:00:00.000Z', url: 'https://ejemplo.test/a', nota: '', ficha: { tipo: 'repo', titulo: 'Proyecto de cotizaciones', queEs: 'Arma cotizaciones', paraQue: 'Ahorrar tiempo', comandos: [], repos: [{ url: 'https://github.com/a/b', clonar: 'git clone https://github.com/a/b.git' }] } };

test('lo guardado entra en la respuesta aunque no haya chats marcados, y enlaza a su ficha', () => conCarpeta(async ({ dir, almacen, marcas }) => {
  const guardados = { buscar: async (t) => (t.includes('cotizaciones') ? [FICHA] : []), contar: async () => 0, listar: async () => [{ ...FICHA, estado: 'listo' }] };
  const ia = iaFalsa({ buscar: ['cotizaciones'] }, { respuesta: 'Guardaste un proyecto.', fuentes: ['m1'] });
  const r = await crearPreguntar({ almacen, marcas, ia, dirReportes: join(dir, 'reportes'), guardados })({ pregunta: '¿qué guardé de cotizaciones?' });
  assert.equal(r.respuesta, 'Guardaste un proyecto.');
  assert.match(ia.prompts[1], /Arma cotizaciones/);
  assert.match(ia.prompts[1], /git clone https:\/\/github\.com\/a\/b\.git/);
  assert.equal(r.fuentes[0].url, '/guardados#g-abc123abc123');
  assert.equal(r.fuentes[0].nombre, 'Guardados');
}));
