import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsearEventoEvolution } from '../src/parse.js';
import { Almacen } from '../src/almacen.js';
import { Vigilados } from '../src/vigilados.js';
import { construirPrompt, resumir } from '../src/resumen.js';
import { crearManejador } from '../src/servidor.js';

const CHAT_OK = '5215511111111@s.whatsapp.net';
const CHAT_NO = '5215522222222@s.whatsapp.net';

async function vigilando(dir, ...chats) {
  const v = new Vigilados({ archivo: join(dir, 'vigilados.json') });
  for (const c of chats) await v.activar(c);
  return v;
}

function evento(jid, texto, { fromMe = false, ts = 1762646400, id = 'ID1' } = {}) {
  return {
    event: 'messages.upsert',
    instance: 'resumen',
    data: {
      key: { remoteJid: jid, fromMe, id },
      pushName: 'Cliente',
      message: { conversation: texto },
      messageTimestamp: ts,
      messageType: 'conversation',
    },
  };
}

// ---------- parse ----------

test('parsea un mensaje de texto de Evolution v2', () => {
  const m = parsearEventoEvolution(evento(CHAT_OK, 'hola, mandame la cotización'));
  assert.equal(m.chat, CHAT_OK);
  assert.equal(m.texto, 'hola, mandame la cotización');
  assert.equal(m.propio, false);
  assert.equal(m.id, 'ID1');
  assert.equal(m.fecha, new Date(1762646400 * 1000).toISOString());
});

test('parsea extendedTextMessage y marca fromMe', () => {
  const p = evento(CHAT_OK, '', { fromMe: true });
  p.data.message = { extendedTextMessage: { text: 'te lo mando mañana' } };
  const m = parsearEventoEvolution(p);
  assert.equal(m.texto, 'te lo mando mañana');
  assert.equal(m.propio, true);
});

test('ignora eventos que no son messages.upsert y mensajes sin texto', () => {
  assert.equal(parsearEventoEvolution({ event: 'connection.update', data: {} }), null);
  const sinTexto = evento(CHAT_OK, '');
  sinTexto.data.message = { videoMessage: { caption: '' } };
  assert.equal(parsearEventoEvolution(sinTexto), null);
});

test('parsea audio con mediaId y mimetype, sin texto', () => {
  const p = evento(CHAT_OK, '');
  p.data.message = { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } };
  const m = parsearEventoEvolution(p);
  assert.equal(m.tipo, 'audio');
  assert.equal(m.mediaId, 'ID1');
  assert.equal(m.mimetype, 'audio/ogg; codecs=opus');
  assert.equal(m.texto, null);
});

test('parsea imagen con caption como texto', () => {
  const p = evento(CHAT_OK, '');
  p.data.message = { imageMessage: { mimetype: 'image/jpeg', caption: 'factura' } };
  const m = parsearEventoEvolution(p);
  assert.equal(m.tipo, 'imagen');
  assert.equal(m.texto, 'factura');
  assert.equal(m.mediaId, 'ID1');
  assert.equal(m.mimetype, 'image/jpeg');
});

test('texto marca tipo texto; un video devuelve null y un grupo ya se acepta', () => {
  assert.equal(parsearEventoEvolution(evento(CHAT_OK, 'hola')).tipo, 'texto');
  const v = evento(CHAT_OK, '');
  v.data.message = { videoMessage: { mimetype: 'video/mp4' } };
  assert.equal(parsearEventoEvolution(v), null);
  const g = parsearEventoEvolution(evento('120363000000@g.us', 'hola'));
  assert.equal(g.chat, '120363000000@g.us');
  assert.equal(g.esGrupo, true);
});
// ---------- almacén ----------

test('guarda solo chats permitidos y filtra por periodo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resumen-'));
  try {
    const almacen = new Almacen({ dir, vigilados: await vigilando(dir, CHAT_OK) });
    await almacen.guardar(parsearEventoEvolution(evento(CHAT_OK, 'viejo', { ts: 1000, id: 'a' })));
    await almacen.guardar(parsearEventoEvolution(evento(CHAT_OK, 'nuevo', { ts: 2000000000, id: 'b' })));
    await almacen.guardar(parsearEventoEvolution(evento(CHAT_NO, 'ajeno', { id: 'c' })));

    const todos = await almacen.leer({ chat: CHAT_OK });
    assert.deepEqual(todos.map((m) => m.texto), ['viejo', 'nuevo']);

    const periodo = await almacen.leer({
      chat: CHAT_OK,
      desde: new Date(1500 * 1000).toISOString(),
      hasta: new Date(3000000000 * 1000).toISOString(),
    });
    assert.deepEqual(periodo.map((m) => m.texto), ['nuevo']);

    const ajeno = await almacen.leer({ chat: CHAT_NO });
    assert.equal(ajeno.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('no duplica un mensaje con el mismo id', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resumen-'));
  try {
    const almacen = new Almacen({ dir, vigilados: await vigilando(dir, CHAT_OK) });
    const m = parsearEventoEvolution(evento(CHAT_OK, 'uno', { id: 'dup' }));
    await almacen.guardar(m);
    await almacen.guardar(m);
    assert.equal((await almacen.leer({ chat: CHAT_OK })).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- resumen ----------

test('el prompt incluye los mensajes y pide separar trabajo y personal', () => {
  const p = construirPrompt([
    { fecha: '2026-11-08T10:00:00.000Z', propio: false, texto: 'ocupo 50 copias para el lunes' },
    { fecha: '2026-11-08T10:01:00.000Z', propio: true, texto: 'listo, te las tengo' },
  ]);
  assert.match(p, /ocupo 50 copias para el lunes/);
  assert.match(p, /yo: listo, te las tengo/i);
  assert.match(p, /asuntos de trabajo/);
  assert.match(p, /"personal"/);
  assert.match(p, /"tareas"/);
});

test('el prompt usa la transcripcion del audio y la descripcion de la imagen', () => {
  const p = construirPrompt([
    { fecha: 'f1', propio: false, tipo: 'audio', texto: null, textoMedia: 'ocupo la factura del lunes' },
    { fecha: 'f2', propio: false, tipo: 'imagen', texto: null, textoMedia: 'foto de un recibo por 500 pesos' },
  ]);
  assert.match(p, /contacto: ocupo la factura del lunes/);
  assert.match(p, /contacto: foto de un recibo por 500 pesos/);
  assert.doesNotMatch(p, /null/);
});

test('un audio sin textoMedia aparece como no procesado', () => {
  const p = construirPrompt([{ fecha: 'f1', propio: true, tipo: 'audio', texto: null }]);
  assert.match(p, /yo: \[audio no procesado\]/);
  assert.doesNotMatch(p, /null/);
});

test('el prompt pide tareas, temas de trabajo y personal, y la fecha de cada tarea', () => {
  const p = construirPrompt([{ fecha: 'f', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /"tareas"/);
  assert.match(p, /"temas"/);
  assert.match(p, /"personal"/);
  assert.match(p, /\[AAAA-MM-DD HH:MM\]/);
  assert.match(p, /"quien"/);
});

test('resumir llama a Gemini con la clave y devuelve el texto', async () => {
  let pedido;
  const fetchFalso = async (url, opts) => {
    pedido = { url, opts, body: JSON.parse(opts.body) };
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: '## Trabajo\n- Entregar 50 copias' }] } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const texto = await resumir({
    mensajes: [{ fecha: 'x', propio: false, texto: 'ocupo 50 copias' }],
    apiKey: 'CLAVE_PRUEBA',
    model: 'gemini-test',
    fetchFn: fetchFalso,
  });
  assert.equal(texto, '## Trabajo\n- Entregar 50 copias');
  assert.match(pedido.url, /models\/gemini-test:generateContent/);
  assert.equal(pedido.opts.headers['x-goog-api-key'], 'CLAVE_PRUEBA');
  assert.doesNotMatch(pedido.url, /CLAVE_PRUEBA|key=/);
  assert.match(pedido.body.contents[0].parts[0].text, /ocupo 50 copias/);
});

test('resumir sin mensajes no llama al modelo', async () => {
  let llamado = false;
  const texto = await resumir({ mensajes: [], apiKey: 'k', fetchFn: async () => { llamado = true; } });
  assert.equal(llamado, false);
  assert.match(texto, /No hay mensajes/);
});

// ---------- servidor ----------

test('webhook guarda el mensaje cuando el secreto es correcto', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resumen-'));
  try {
    const almacen = new Almacen({ dir, vigilados: await vigilando(dir, CHAT_OK) });
    const manejar = crearManejador({ almacen, secreto: 'S3CRETO' });
    const r = await manejar({
      metodo: 'POST',
      ruta: '/webhook/evolution',
      cabeceras: { apikey: 'S3CRETO' },
      cuerpo: evento(CHAT_OK, 'hola'),
    });
    assert.equal(r.estado, 200);
    assert.equal((await almacen.leer({ chat: CHAT_OK })).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('webhook rechaza un secreto incorrecto', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resumen-'));
  try {
    const almacen = new Almacen({ dir, vigilados: await vigilando(dir, CHAT_OK) });
    const manejar = crearManejador({ almacen, secreto: 'S3CRETO' });
    const r = await manejar({
      metodo: 'POST',
      ruta: '/webhook/evolution',
      cabeceras: { apikey: 'MAL' },
      cuerpo: evento(CHAT_OK, 'hola'),
    });
    assert.equal(r.estado, 401);
    assert.equal((await almacen.leer({ chat: CHAT_OK })).length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- fecha y hora locales en el prompt ----------

test('el prompt muestra cada mensaje con [AAAA-MM-DD HH:MM] en hora local', () => {
  const utc = new Date('2026-11-08T10:05:00.000Z');
  const pad = (n) => String(n).padStart(2, '0');
  const esperado = `[${utc.getFullYear()}-${pad(utc.getMonth() + 1)}-${pad(utc.getDate())} ${pad(utc.getHours())}:${pad(utc.getMinutes())}]`;
  const p = construirPrompt([{ fecha: utc.toISOString(), propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.ok(p.includes(`${esperado} contacto: hola`), p);
  assert.ok(!p.includes('2026-11-08T10:05'), 'no debe quedar el ISO UTC');
});

test('un mensaje a las 23:30 locales conserva su dia local, no el UTC', () => {
  const local = new Date(2026, 10, 9, 23, 30);
  const p = construirPrompt([{ fecha: local.toISOString(), propio: true, tipo: 'texto', texto: 'x' }]);
  assert.ok(p.includes('[2026-11-09 23:30] yo: x'), p);
});

test('las instrucciones exigen citar fecha y hora en la misma forma y ya no dicen "fecha si aparece"', () => {
  const p = construirPrompt([{ fecha: new Date().toISOString(), propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /\[AAAA-MM-DD HH:MM\]/);
  assert.doesNotMatch(p, /fecha si aparece/i);
});

test('resumir pide JSON estructurado y devuelve las tres listas ya limpias', async () => {
  let cuerpo;
  const datos = {
    tareas: [{ tarea: 'Entregar 50 copias', quien: 'Ana', cuando: '[2026-11-10 13:22]' }, { tarea: '   ', quien: 'x', cuando: '' }],
    temas: [{ titulo: 'Imprenta', detalle: 'Se acordó la fecha.' }],
    personal: [],
  };
  const fetchFn = async (url, opts) => {
    cuerpo = JSON.parse(opts.body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(datos) }] } }] }), { status: 200 });
  };
  const r = await resumir({ mensajes: [{ fecha: 'x', propio: false, texto: 'ocupo 50 copias' }], apiKey: 'k', fetchFn });
  assert.equal(cuerpo.generationConfig.responseMimeType, 'application/json');
  assert.ok(cuerpo.generationConfig.responseSchema, 'manda el esquema');
  assert.deepEqual(r, {
    panorama: '',
    tareas: [{ tarea: 'Entregar 50 copias', contexto: '', requisitos: [], plazo: '', entregable: '', mensaje: '', mensajeId: '', quien: 'Ana', cuando: '[2026-11-10 13:22]' }],
    temas: [{ titulo: 'Imprenta', detalle: 'Se acordó la fecha.', cuando: '', mensajeId: '' }],
    personal: [],
  });
});

test('si Gemini no devuelve JSON válido, resumir regresa el texto tal cual', async () => {
  const fetchFn = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '## Trabajo\n- algo' }] } }] }), { status: 200 });
  assert.equal(await resumir({ mensajes: [{ fecha: 'x', propio: false, texto: 'a' }], apiKey: 'k', fetchFn }), '## Trabajo\n- algo');
});

test('el prompt de un chat individual usa el nombre del contacto cuando se conoce', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }], { contacto: 'Pedro Muñoz' });
  assert.match(p, /Pedro Muñoz: hola/);
  assert.ok(!p.includes('contacto: hola'));
});

test('el prompt pide tareas que se entiendan solas y define "cuando" como el momento en que se pidieron', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /se entienda sin leer la conversación/);
  assert.match(p, /cuándo me la pidieron/);
});

function respuesta(datos) {
  return async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(datos) }] } }] }), { status: 200 });
}

test('resumir conserva el panorama, el contexto y el mensaje literal de cada tarea', async () => {
  const datos = {
    panorama: '  Ana y yo hablamos de la imprenta.  ',
    tareas: [{ tarea: 'Entregar 50 copias a Ana', contexto: 'Son para la junta del viernes.', mensaje: 'Ocupo 50 copias para el viernes', quien: 'Ana', cuando: '[2026-11-10 13:22]' }],
    temas: [], personal: [],
  };
  const r = await resumir({ mensajes: [{ fecha: 'x', propio: false, texto: 'hola, ocupo 50 copias para el viernes por favor' }], apiKey: 'k', fetchFn: respuesta(datos) });
  assert.equal(r.panorama, 'Ana y yo hablamos de la imprenta.');
  assert.equal(r.tareas[0].contexto, 'Son para la junta del viernes.');
  assert.equal(r.tareas[0].mensaje, 'Ocupo 50 copias para el viernes');
});

test('un mensaje citado que no aparece en la conversación se descarta; los puntos suspensivos y las mayúsculas no cuentan', async () => {
  const datos = {
    panorama: '',
    tareas: [
      { tarea: 'A', contexto: '', mensaje: 'esto nunca se dijo', quien: '', cuando: '' },
      { tarea: 'B', contexto: '', mensaje: 'OCUPO 50 copias…', quien: '', cuando: '' },
    ],
    temas: [], personal: [],
  };
  const r = await resumir({ mensajes: [{ fecha: 'x', propio: false, texto: 'Ocupo 50  copias para el viernes' }], apiKey: 'k', fetchFn: respuesta(datos) });
  assert.equal(r.tareas[0].mensaje, '');
  assert.equal(r.tareas[1].mensaje, 'OCUPO 50 copias…');
});

test('el prompt pide el panorama, el contexto y la cita literal, y detalles con quién dijo qué', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /"panorama"/);
  assert.match(p, /"contexto"/);
  assert.match(p, /"mensaje"[^\n]*tal cual/);
  assert.match(p, /quién dijo o decidió qué/);
});

test('el prompt pide hablarle al dueño de tú y no llamarlo "el usuario"', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /de tú/);
  assert.match(p, /nunca lo llames «el usuario»/);
});

const LOCAL = (h, min) => new Date(2026, 10, 10, h, min, 0).toISOString();
const CONVERSACION = [
  { id: 'A1', fecha: LOCAL(13, 20), propio: true, texto: 'listo' },
  { id: 'A2', fecha: LOCAL(13, 22), propio: false, texto: 'Ocupo 50 copias para el viernes' },
  { id: 'A3', fecha: LOCAL(13, 22), propio: true, texto: 'va' },
  { id: 'A4', fecha: LOCAL(15, 0), propio: false, texto: 'También manda la factura' },
];

test('cada tarea queda ligada al mensaje donde se pidió: por la cita y, si no hay, por la hora', async () => {
  const datos = {
    panorama: '',
    tareas: [
      { tarea: 'Por cita', contexto: '', mensaje: 'manda la factura', quien: '', cuando: '[2026-11-10 13:22]' },
      { tarea: 'Por hora', contexto: '', mensaje: '', quien: '', cuando: '[2026-11-10 13:22]' },
      { tarea: 'Sin dato', contexto: '', mensaje: '', quien: '', cuando: '' },
    ],
    temas: [], personal: [],
  };
  const r = await resumir({ mensajes: CONVERSACION, apiKey: 'k', fetchFn: respuesta(datos) });
  assert.equal(r.tareas[0].mensajeId, 'A4', 'la cita manda aunque la hora no coincida');
  assert.equal(r.tareas[1].mensajeId, 'A2', 'a la misma hora se prefiere el mensaje ajeno');
  assert.equal(r.tareas[2].mensajeId, '');
});

test('los temas y lo personal traen la hora de su primer mensaje y quedan ligados a él', async () => {
  const datos = {
    panorama: '', tareas: [],
    temas: [{ titulo: 'Imprenta', detalle: 'd', cuando: '[2026-11-10 13:22]' }, { titulo: 'Sin hora', detalle: 'd', cuando: '' }],
    personal: [{ titulo: 'Cena', detalle: 'd', cuando: '[2026-11-10 15:00]' }],
  };
  const r = await resumir({ mensajes: CONVERSACION, apiKey: 'k', fetchFn: respuesta(datos) });
  assert.equal(r.temas[0].mensajeId, 'A2');
  assert.equal(r.temas[1].mensajeId, '');
  assert.equal(r.personal[0].mensajeId, 'A4');
});

test('el prompt pide la hora del primer mensaje de cada tema', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /"titulo"[^\n]*"detalle"[^\n]*"cuando"|"cuando"[^\n]*primer mensaje/);
});

// ---------- detalle para poder trabajar sin leer la conversación ----------

test('las tareas traen requisitos, plazo y entregable, y el esquema los exige', async () => {
  let cuerpo;
  const datos = {
    panorama: 'p',
    tareas: [{ tarea: 'Etiquetar los tickets', contexto: 'Es para el cierre.', requisitos: ['  Usar la etiqueta "urgente"  ', '', 'Son 1000 tickets', 5], plazo: 'viernes 20 de noviembre', entregable: 'Hoja de cálculo para Pedro', mensaje: '', quien: 'Pedro', cuando: '' }],
    temas: [], personal: [],
  };
  const fetchFn = async (url, opts) => { cuerpo = JSON.parse(opts.body); return respuesta(datos)(); };
  const r = await resumir({ mensajes: [{ fecha: 'x', propio: false, texto: 'a' }], apiKey: 'k', fetchFn });
  assert.deepEqual(r.tareas[0].requisitos, ['Usar la etiqueta "urgente"', 'Son 1000 tickets']);
  assert.equal(r.tareas[0].plazo, 'viernes 20 de noviembre');
  assert.equal(r.tareas[0].entregable, 'Hoja de cálculo para Pedro');
  const req = cuerpo.generationConfig.responseSchema.properties.tareas.items;
  for (const campo of ['requisitos', 'plazo', 'entregable']) assert.ok(req.required.includes(campo), campo);
  assert.equal(req.properties.requisitos.type, 'ARRAY');
});

test('el prompt pide datos concretos para que otra persona (o una IA) pueda hacer la tarea', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola' }]);
  assert.match(p, /"requisitos"/);
  assert.match(p, /cifras, nombres, enlaces/);
  assert.match(p, /"plazo"/);
  assert.match(p, /"entregable"/);
  assert.match(p, /de tres a cinco frases/);
});

test('el prompt manda lo que no es trabajo a «personal» y no pide signos de interrogación', () => {
  const p = construirPrompt([{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'hola', nombre: 'Ana' }]);
  assert.doesNotMatch(p, /\(\?\)/);
  assert.match(p, /No uses signos de interrogación/);
  assert.match(p, /"temas": SOLO asuntos de trabajo/);
  assert.match(p, /amigos, familia, pareja/);
  assert.match(p, /lista vacía/);
});

test('quien escribe con un nombre sin letras ni números no se cuela como símbolo en el resumen', () => {
  const p = construirPrompt([
    { fecha: '2026-11-09T15:00:00.000Z', propio: false, esGrupo: true, tipo: 'texto', texto: 'hola', nombre: '✨' },
    { fecha: '2026-11-09T15:01:00.000Z', propio: false, esGrupo: true, tipo: 'texto', texto: 'qué tal', nombre: 'Ana' },
  ]);
  assert.match(p, /\] alguien sin nombre: hola/);
  assert.doesNotMatch(p, /✨/);
  assert.match(p, /\] Ana: qué tal/);
});

test('resumir quita los (?) que el modelo escriba de todas las secciones', async () => {
  const salida = { panorama: 'Hablaron (?) de planes.', tareas: [], temas: [], personal: [{ titulo: 'Planes (?)', detalle: 'Quieren salir el viernes (?)', cuando: '' }] };
  const ia = { generar: async () => ({ texto: JSON.stringify(salida), proveedor: 'gemini', saltados: [] }) };
  const r = await resumir({ mensajes: [{ fecha: '2026-11-09T15:00:00.000Z', propio: false, tipo: 'texto', texto: 'x' }], ia });
  assert.equal(r.panorama, 'Hablaron de planes.');
  assert.equal(r.personal[0].titulo, 'Planes');
  assert.equal(r.personal[0].detalle, 'Quieren salir el viernes');
});
