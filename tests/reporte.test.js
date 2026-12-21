import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resumenAHtml, escaparHtml, markdownAHtml, renderReporte, guardarReporte } from '../src/reporte.js';

test('escaparHtml escapa & < > " \'', () => {
  assert.equal(escaparHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});

test('markdownAHtml escapa script antes de convertir', () => {
  const html = markdownAHtml('- <script>alert(1)</script>');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('markdownAHtml convierte encabezados, listas y parrafos', () => {
  const html = markdownAHtml('## Trabajo\n### Temas\n- uno\n- dos\n\nTexto libre');
  assert.ok(html.includes('<h2>Trabajo</h2>'));
  assert.ok(html.includes('<h3>Temas</h3>'));
  assert.ok(html.includes('<ul><li>uno</li><li>dos</li></ul>'));
  assert.ok(html.includes('<p>Texto libre</p>'));
});

test('renderReporte produce documento completo y escapa metadatos', () => {
  const html = renderReporte({
    chat: '<b>Grupo</b>', nombre: 'A"B', desde: '2026-11-01', hasta: '2026-11-09',
    markdown: '## Trabajo\n- x', mensajes: 3,
  });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('name="viewport"'));
  assert.ok(html.includes('prefers-color-scheme'));
  assert.ok(html.includes('A&quot;B'));
  // Sin nombre, el título cae al identificador del chat, escapado.
  const sinNombre = renderReporte({ chat: '<b>Grupo</b>', markdown: '## Trabajo', mensajes: 1 });
  assert.ok(sinNombre.includes('&lt;b&gt;Grupo&lt;/b&gt;'));
  assert.ok(!sinNombre.includes('<b>Grupo</b>'));
});

test('renderReporte titula con el nombre, no con el id; el periodo sale legible y no en ISO', () => {
  const html = renderReporte({
    chat: '120363000000000009@g.us', nombre: 'Bodega Norte',
    desde: new Date(2026, 10, 9, 0, 0, 0, 0).toISOString(), hasta: new Date(2026, 10, 9, 23, 59, 59, 999).toISOString(),
    markdown: '## Trabajo\n- x', mensajes: 5,
  });
  assert.match(html, /<h1>Bodega Norte<\/h1>/);
  assert.match(html, /<title>Bodega Norte<\/title>/);
  assert.ok(!html.includes('<h1>120363000000000009@g.us</h1>'));
  assert.ok(html.includes('lunes 9 de noviembre de 2026'));
  assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:/.test(html), 'no debe mostrar fechas ISO');
  assert.match(html, /5 mensajes/);
});

test('renderReporte con un solo mensaje dice "1 mensaje"', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 1 });
  assert.match(html, /1 mensaje(?!s)/);
});

test('renderReporte sin mensajes en el periodo dice de qué fechas sí hay mensajes guardados', () => {
  const html = renderReporte({
    chat: 'a@g.us', nombre: 'Bodega Norte', markdown: 'No hay mensajes en ese periodo.', mensajes: 0,
    guardados: { primero: new Date(2026, 6, 29, 10).toISOString(), ultimo: new Date(2026, 10, 9, 19).toISOString() },
  });
  assert.match(html, /No hay mensajes guardados de este chat en ese periodo/);
  assert.match(html, /Este chat tiene mensajes guardados del 29 de julio al 9 de noviembre de 2026\. Prueba con otro periodo\./);
  assert.ok(!html.includes('Se empezó a vigilar'), 'ya no afirma que solo se guarda desde que se vigila');
});

test('renderReporte sin mensajes en todo el chat explica que los nuevos se guardan al llegar', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '', mensajes: 0, guardados: null });
  assert.match(html, /No hay mensajes guardados de este chat en ese periodo/);
  assert.match(html, /Todavía no hay ningún mensaje guardado de este chat\. Los que lleguen se guardan solos\./);
});

test('renderReporte con mensajes muestra el resumen y no la nota de vacío', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo\n- entregar copias', mensajes: 2 });
  assert.match(html, /<li>entregar copias<\/li>/);
  assert.ok(!html.includes('No hay mensajes guardados'));
});

test('renderReporte lleva el enlace de vuelta al panel y el pie con versión', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 1, version: '9.8.7' });
  assert.match(html, /<a class="volver" href="\/">[\s\S]*Volver al panel<\/a>/);
  const pie = html.match(/<footer[^>]*>([\s\S]*?)<\/footer>/);
  assert.ok(pie && pie[1].includes('v9.8.7') && pie[1].includes('Desarrollado por JP'));
  assert.ok(!html.includes('<script'), 'el reporte no lleva scripts');
});

test('renderReporte trae estilo de impresión y respeta el modo oscuro', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 1 });
  assert.match(html, /@media print/);
  assert.match(html, /prefers-color-scheme:\s*dark/);
});
test('guardarReporte escribe dir/<id>.html', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rep-'));
  try {
    const id = await guardarReporte({ dir, html: '<p>hola</p>' });
    assert.match(id, /^[a-z0-9-]+$/);
    await access(join(dir, `${id}.html`));
    assert.equal(await readFile(join(dir, `${id}.html`), 'utf8'), '<p>hola</p>');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('renderReporte sin mensajes no mete el aviso dentro de otra tarjeta', () => {
  const vacio = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '', mensajes: 0 });
  assert.match(vacio, /<main class="contenido sin-tarjeta">/);
  const lleno = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 2 });
  assert.match(lleno, /<main class="contenido">/);
});

test('renderReporte enlaza a la conversación del mismo periodo', () => {
  const html = renderReporte({
    chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 2,
    enlaceConversacion: '/conversacion?chat=a%40g.us&desde=D&hasta=H',
  });
  assert.match(html, /<a class="pestana" href="\/conversacion\?chat=a%40g\.us&amp;desde=D&amp;hasta=H">Conversación<\/a>/);
  const sin = renderReporte({ chat: 'a@g.us', nombre: 'X', markdown: '## Trabajo', mensajes: 2 });
  assert.ok(!sin.includes('Ver conversación'));
});

test('markdownAHtml vuelve etiqueta la fecha que cita cada tarea y deja intacto lo demás', () => {
  const html = markdownAHtml('- Enviar la cotización, pedida por Ana el [2026-11-09 09:12].\n- Sin fecha [x] ni [2026-13-45 99:99]');
  assert.match(html, /<time class="cita" datetime="2026-11-09T09:12">9 nov, 09:12<\/time>/);
  assert.ok(!html.includes('[2026-11-09 09:12]'));
  assert.ok(html.includes('[x]'), 'otros corchetes no se tocan');
  assert.ok(!/<time[^>]*2026-13-45/.test(html), 'una fecha imposible no se convierte');
  const hostil = markdownAHtml('- <b>[2026-11-09 09:12]</b>');
  assert.ok(hostil.includes('&lt;b&gt;') && !hostil.includes('<b>'));
});

test('nuevoIdReporte da un id válido y distinto cada vez', async () => {
  const { nuevoIdReporte } = await import('../src/reporte.js');
  const a = nuevoIdReporte();
  const b = nuevoIdReporte();
  assert.match(a, /^[a-z0-9-]{8,60}$/);
  assert.notEqual(a, b);
});

test('guardarReporte usa el id que se le da, para poder enlazarlo antes de escribirlo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rep-'));
  try {
    const id = await guardarReporte({ dir, html: '<p>x</p>', id: 'abc-123' });
    assert.equal(id, 'abc-123');
    assert.equal(await readFile(join(dir, 'abc-123.html'), 'utf8'), '<p>x</p>');
    await assert.rejects(guardarReporte({ dir, html: '<p>y</p>', id: 'abc-123' }), /existe/, 'no pisa un reporte existente');
    for (const malo of ['../x', 'a/b', 'A-1', '', 'a b', 'x'.repeat(80)]) {
      await assert.rejects(guardarReporte({ dir, html: '<p>z</p>', id: malo }), /id/, `rechaza ${JSON.stringify(malo)}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('markdownAHtml convierte **negritas** y *cursivas* sin dejar asteriscos y sin abrir la puerta a HTML', () => {
  const html = markdownAHtml('- **Reporte de ventas:** Equipo Azul envió la lista [2026-11-10 13:22]\n- texto con *énfasis* y **(?)** al final\n- <b>**x**</b> y 2 * 3 * 4');
  assert.ok(html.includes('<li><strong>Reporte de ventas:</strong> Equipo Azul envió la lista <time class="cita"'), html);
  assert.ok(html.includes('<em>énfasis</em>') && html.includes('<strong>(?)</strong>'));
  assert.ok(html.includes('&lt;b&gt;<strong>x</strong>&lt;/b&gt;'), 'el HTML ajeno sigue escapado');
  assert.ok(html.includes('2 * 3 * 4'), 'un asterisco suelto no se toca');
  assert.ok(!/\*\*/.test(html.replace('2 * 3 * 4', '')), 'no quedan ** sueltos');
});

test('markdownAHtml reconoce las viñetas con negrita al inicio como etiqueta del punto', () => {
  const html = markdownAHtml('- **Normativa:** Se implementó la detección');
  assert.match(html, /<li><strong class="etiqueta">Normativa:<\/strong> Se implementó la detección<\/li>|<li><strong>Normativa:<\/strong> Se implementó/);
});

const RESUMEN = {
  panorama: 'Ana y Beto coordinan la imprenta de noviembre.',
  tareas: [
    { tarea: 'Aplicar ajustes visuales al reporte', contexto: 'Es para la entrega del jueves.', mensaje: 'Ocupo los ajustes <b>ya</b>', quien: 'Ana <b>', cuando: '[2026-11-10 13:22]' },
    { tarea: 'Revisar la detección de imágenes', contexto: '', mensaje: '', quien: 'Beto', cuando: '' },
  ],
  temas: [{ titulo: 'Infraestructura', detalle: 'Caídas nocturnas en el endpoint de precios.' }, { titulo: 'Normativa', detalle: 'Se marca error crítico.' }],
  personal: [{ titulo: 'Cumpleaños', detalle: 'Reunión por el cumpleaños del Toro.' }],
};

test('renderReporte abre con "De qué trata" cuando hay panorama', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 344 });
  assert.match(html, /<section class="panorama"><h2>De qué trata<\/h2><p>Ana y Beto coordinan la imprenta de noviembre\.<\/p><\/section>/);
  assert.ok(html.indexOf('De qué trata') < html.indexOf('Lo que te pidieron'));
  const sin = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: { ...RESUMEN, panorama: '' }, mensajes: 3 });
  assert.ok(!sin.includes('De qué trata'));
});

test('cada tarea muestra qué hacer, su contexto, el mensaje original y quién y cuándo la pidió', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 344 });
  assert.match(html, /<ul class="tareas">/);
  const filas = html.match(/<li class="tarea-fila">[\s\S]*?<\/li>/g);
  assert.equal(filas.length, 2);
  assert.match(filas[0], /<p class="tarea">Aplicar ajustes visuales al reporte<\/p>/);
  assert.match(filas[0], /<p class="contexto">Es para la entrega del jueves\.<\/p>/);
  assert.match(filas[0], /<q class="mensaje">Ocupo los ajustes &lt;b&gt;ya&lt;\/b&gt;<\/q>/);
  assert.match(filas[0], /Te lo pidió <strong>Ana &lt;b&gt;<\/strong> · <time datetime="2026-11-10T13:22">10 nov, 13:22<\/time>/);
  assert.ok(!html.includes('<b>'), 'todo se escapa');
  assert.ok(!filas[1].includes('class="contexto"') && !filas[1].includes('class="mensaje"'), 'sin contexto ni mensaje no se pintan vacíos');
  assert.match(filas[1], /Te lo pidió <strong>Beto<\/strong>/);
  assert.ok(!filas[1].includes('<time'));
});

test('renderReporte pone en la pestaña Resumen el panorama, los temas de trabajo y lo personal', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 344 });
  const panel = html.match(/<section class="panel" id="panel-resumen"[\s\S]*?<\/section>\s*<section class="panel" id="panel-tareas"/)[0];
  assert.match(panel, /De qué trata/);
  assert.match(panel, /Temas de trabajo/);
  assert.match(panel, /<strong>Infraestructura<\/strong>/);
  assert.match(panel, /Caídas nocturnas en el endpoint de precios\./);
  assert.match(panel, /Personal/);
  assert.match(html, /2 tareas · 2 temas · 1 personal/);
});

test('renderReporte con listas vacías lo dice en vez de mostrar una tabla o columna vacía', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: { tareas: [], temas: [], personal: [] }, mensajes: 4 });
  assert.ok(!html.includes('class="tareas"'));
  assert.match(html, /Ninguna tarea en este periodo\./);
  assert.match(html, /Sin temas de trabajo\./);
  assert.match(html, /Nada personal\./);
});

test('las tareas son una lista de acción: casilla para marcarlas, título, quién y cuándo, y detalle plegado', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 344, paqueteId: 'r-1' });
  assert.match(html, /<h2>Lo que te pidieron /);
  assert.match(html, /<input type="checkbox" class="hecha" data-n="0" aria-label="Marcar como hecha: /);
  assert.match(html, /<details class="detalle-tarea"><summary>Contexto y evidencia<\/summary>/);
  assert.ok(!html.includes('<table'));
});

test('la pestaña Tareas lleva la cuenta y el reporte tiene pestañas accesibles', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 344, enlaceConversacion: '/conversacion?chat=a' });
  assert.match(html, /<div class="pestanas" role="tablist"/);
  assert.match(html, /<button type="button" role="tab" id="tab-resumen" aria-selected="true" aria-controls="panel-resumen">Resumen<\/button>/);
  assert.match(html, /<button type="button" role="tab" id="tab-tareas" aria-selected="false" aria-controls="panel-tareas">Tareas <span class="cuenta">2<\/span><\/button>/);
  assert.match(html, /<a class="pestana" href="\/conversacion\?chat=a">Conversación<\/a>/);
  assert.match(html, /localStorage/, 'las casillas se recuerdan');
});

test('sin detalle que mostrar la tarea no lleva el desplegable vacío', () => {
  const resumen = { tareas: [{ tarea: 'Mandar la factura', quien: 'Ana', cuando: '' }], temas: [], personal: [] };
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen, mensajes: 3, paqueteId: 'r-1' });
  assert.ok(!html.includes('class="detalle-tarea"'));
});

test('el encabezado ofrece copiar para IA (primario) y descargar; cada tarea, copiar solo ella', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: { tareas: [{ tarea: 'T', contexto: 'c', quien: 'Ana', cuando: '' }], temas: [], personal: [] }, mensajes: 3, paqueteId: 'r-1' });
  assert.match(html, /<button type="button" class="copiar" data-url="\/reportes\/r-1\.md">Copiar para IA<\/button>/);
  assert.match(html, /<a class="descargar" href="\/reportes\/r-1\.zip" download>Descargar \.zip<\/a>/);
  assert.match(html, /<button type="button" class="copiar-tarea" data-url="\/reportes\/r-1\.md\?tarea=1">Copiar esta tarea para IA<\/button>/);
});

test('quién pidió: un nombre genérico se sustituye por el nombre del chat y "yo" por "Lo pediste tú"', () => {
  const resumen = { tareas: [
    { tarea: 'Mandar la factura', quien: 'contacto', cuando: '' },
    { tarea: 'Revisar el contrato', quien: 'alguien del grupo', cuando: '' },
    { tarea: 'Llamar al banco', quien: '', cuando: '' },
    { tarea: 'Pagar la renta', quien: 'yo', cuando: '' },
    { tarea: 'Enviar el reporte', quien: 'Beto', cuando: '' },
  ], temas: [], personal: [] };
  const html = renderReporte({ chat: 'a@g.us', nombre: 'Pedro Muñoz', resumen, mensajes: 9 });
  const meta = [...html.matchAll(/<p class="origen">(.*?)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(meta, [
    'Te lo pidió <strong>Pedro Muñoz</strong>', 'Te lo pidió <strong>Pedro Muñoz</strong>', 'Te lo pidió <strong>Pedro Muñoz</strong>',
    'Lo pediste tú', 'Te lo pidió <strong>Beto</strong>',
  ]);
});

test('quién pidió sin nombre de chat ni nombre propio no escribe "contacto": omite la línea', () => {
  const resumen = { tareas: [{ tarea: 'Mandar la factura', quien: 'contacto', cuando: '' }], temas: [], personal: [] };
  const html = renderReporte({ chat: 'a@g.us', resumen, mensajes: 3 });
  assert.ok(!html.includes('contacto'));
  assert.ok(!html.includes('class="origen"'));
});

const ENLACE = '/conversacion?chat=a%40g.us&desde=2026-11-10&hasta=2026-11-10&reporte=r1';

test('cada tarea, tema y asunto personal enlaza a su mensaje en la conversación', () => {
  const resumen = {
    panorama: '',
    tareas: [{ tarea: 'T1', contexto: '', mensaje: '', mensajeId: 'ID 1&', quien: 'Ana', cuando: '' }, { tarea: 'T2', contexto: '', mensaje: '', mensajeId: '', quien: 'Ana', cuando: '' }],
    temas: [{ titulo: 'Tema', detalle: 'd', cuando: '', mensajeId: 'M2' }],
    personal: [{ titulo: 'Pers', detalle: 'd', cuando: '', mensajeId: '' }],
  };
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen, mensajes: 9, enlaceConversacion: ENLACE });
  const filas = html.match(/<li class="tarea-fila">[\s\S]*?<\/li>/g);
  assert.ok(filas[0].includes(`<a class="ver-mensaje" href="${ENLACE.replace(/&/g, '&amp;')}&amp;msg=ID%201%26"`), 'con id va al mensaje');
  assert.match(filas[0], /aria-label="Ver en la conversación: T1"/);
  assert.match(filas[0], />Ver en la conversación<\/a>/);
  assert.ok(filas[1].includes(`href="${ENLACE.replace(/&/g, '&amp;')}"`) && !filas[1].includes('msg='), 'sin id va a la conversación del periodo');
  const temas = html.match(/<ul class="temas">[\s\S]*?<\/ul>/g);
  assert.ok(temas[0].includes('&amp;msg=M2'));
  assert.ok(temas[1].includes('class="ver-mensaje"') && !temas[1].includes('msg='));
});

test('sin enlace a la conversación no se pintan enlaces a mensajes', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'X', resumen: RESUMEN, mensajes: 9 });
  assert.ok(!html.includes('class="ver-mensaje"'));
});

// ---------- detalle, hilo y paquete para el agente ----------

const CONV = [
  { id: 'a', fecha: new Date(2026, 10, 9, 9, 0).toISOString(), quien: 'Pedro', propio: false, tipo: 'texto', texto: 'Buen día <b>equipo</b>' },
  { id: 'b', fecha: new Date(2026, 10, 9, 9, 1).toISOString(), quien: 'Yo', propio: true, tipo: 'texto', texto: 'Hola' },
  { id: 'c', fecha: new Date(2026, 10, 9, 9, 2).toISOString(), quien: 'Pedro', propio: false, tipo: 'imagen', texto: 'el error', textoMedia: 'Captura con error 500', mediaId: 'IMG1', mimetype: 'image/jpeg', archivo: true },
  { id: 'd', fecha: new Date(2026, 10, 9, 9, 3).toISOString(), quien: 'Pedro', propio: false, tipo: 'audio', texto: '', textoMedia: 'transcripción del audio', mediaId: 'AUD1', archivo: true },
  { id: 'e', fecha: new Date(2026, 10, 9, 9, 4).toISOString(), quien: 'Pedro', propio: false, tipo: 'imagen', texto: '', mediaId: 'IMG9', archivo: false },
];
const TAREA = { tarea: 'Corregir el pago', contexto: 'ctx', requisitos: ['Usar <tarjeta> 4242', 'Rama pagos'], plazo: 'hoy 5 pm', entregable: 'Parche', mensaje: 'el error', mensajeId: 'c', quien: 'Pedro', cuando: '[2026-11-09 09:02]' };
const RES = { panorama: 'p', tareas: [TAREA], temas: [], personal: [] };

test('cada tarea muestra plazo, entregable y requisitos, escapados', () => {
  const html = resumenAHtml(RES, 'Pedro', '', CONV);
  assert.match(html, /<p class="plazo"><strong>Plazo:<\/strong> hoy 5 pm<\/p>/);
  assert.match(html, /<p class="entrega"><strong>Entregable:<\/strong> Parche<\/p>/);
  assert.match(html, /<ul class="requisitos"><li>Usar &lt;tarjeta&gt; 4242<\/li><li>Rama pagos<\/li><\/ul>/);
});

test('cada tarea trae plegado el hilo de la conversación con imágenes y audios como evidencia', () => {
  const html = resumenAHtml(RES, 'Pedro', '', CONV);
  assert.match(html, /<details class="hilo"><summary>Ver la conversación alrededor \(5 mensajes\)<\/summary>/);
  assert.match(html, /Buen día &lt;b&gt;equipo&lt;\/b&gt;/, 'el texto del hilo se escapa');
  assert.match(html, /<li class="principal"/, 'se marca el mensaje del pedido');
  assert.match(html, /<img class="miniatura" src="\/medios\/IMG1" alt="Captura con error 500" loading="lazy">/);
  assert.match(html, /transcripción del audio/);
  assert.match(html, /imagen no disponible/);
  assert.ok(!html.includes('/medios/IMG9'), 'sin archivo no hay miniatura');
});

test('sin conversación o sin mensaje de origen no hay hilo', () => {
  assert.ok(!resumenAHtml(RES, 'G', '', []).includes('class="hilo"'));
  assert.ok(!resumenAHtml({ ...RES, tareas: [{ ...TAREA, mensajeId: '' }] }, 'G', '', CONV).includes('class="hilo"'));
});

test('el reporte ofrece copiar el texto y descargar el paquete cuando hay datos guardados', () => {
  const html = renderReporte({ chat: 'x', nombre: 'G', desde: '2026-11-09', hasta: '2026-11-09', resumen: RES, mensajes: 5, conversacion: CONV, paqueteId: 'abc-123' });
  assert.match(html, /data-url="\/reportes\/abc-123\.md"/);
  assert.match(html, /href="\/reportes\/abc-123\.zip" download/);
  assert.match(html, /navigator\.clipboard\.writeText/);
  const sin = renderReporte({ chat: 'x', nombre: 'G', desde: '2026-11-09', hasta: '2026-11-09', resumen: RES, mensajes: 5 });
  assert.ok(!sin.includes('Copiar para IA'));
});

test('la fecha de una tarea se lee bien aunque Gemini la mande sin corchetes', () => {
  const html = resumenAHtml({ panorama: '', tareas: [{ tarea: 't', quien: 'Ana', cuando: '2026-11-09 09:06' }], temas: [], personal: [] });
  assert.match(html, /<time datetime="2026-11-09T09:06">9 nov, 09:06<\/time>/);
});

const RESUMEN_P = { panorama: 'Ana y Beto hablaron del viaje; Beto confirmó.', tareas: [], temas: [], personal: [{ titulo: 'Viaje', detalle: 'Ana propuso salir el viernes y Anabel dijo que sí.', cuando: '', mensajeId: '' }] };
const CONV_P = [
  { id: 'm1', fecha: '2026-11-09T15:00:00.000Z', quien: 'Ana', propio: false, tipo: 'texto', texto: 'a' },
  { id: 'm2', fecha: '2026-11-09T15:01:00.000Z', quien: 'Beto', propio: false, tipo: 'texto', texto: 'b' },
  { id: 'm3', fecha: '2026-11-09T15:02:00.000Z', quien: 'Ana', propio: false, tipo: 'texto', texto: 'c' },
  { id: 'm4', fecha: '2026-11-09T15:03:00.000Z', quien: 'Yo', propio: true, tipo: 'texto', texto: 'd' },
  { id: 'm5', fecha: '2026-11-09T15:04:00.000Z', quien: 'Alguien', propio: false, tipo: 'texto', texto: 'e' },
];

test('el reporte lista a los participantes con su número de mensajes, el más activo primero', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'Viaje', resumen: RESUMEN_P, conversacion: CONV_P, mensajes: 5 });
  const bloque = /<ul class="participantes"[\s\S]*?<\/ul>/.exec(html)?.[0] ?? '';
  assert.match(bloque, /Ana[\s\S]*<b>2<\/b>[\s\S]*Beto[\s\S]*<b>1<\/b>[\s\S]*Tú[\s\S]*<b>1<\/b>/);
  assert.ok(!/Alguien/.test(bloque), 'los nombres genéricos no son participantes');
});

test('los nombres de los participantes se resaltan en el texto, solo como palabra completa', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'Viaje', resumen: RESUMEN_P, conversacion: CONV_P, mensajes: 5 });
  assert.match(html, /<span class="persona">Ana<\/span> propuso/);
  assert.match(html, /<span class="persona">Beto<\/span> confirmó/);
  assert.ok(html.includes('Anabel dijo') && !html.includes('persona">Ana</span>bel'), 'Anabel no es Ana');
});

test('el botón de descargar es secundario y distinto de los demás botones', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'Viaje', resumen: RESUMEN_P, conversacion: CONV_P, mensajes: 5, paqueteId: 'abc-123' });
  assert.match(html, /class="descargar"[^>]*>[\s\S]*?Descargar \.zip/);
});

test('sin conversación no hay lista de participantes', () => {
  const html = renderReporte({ chat: 'a@g.us', nombre: 'Viaje', resumen: RESUMEN_P, mensajes: 5 });
  assert.ok(!html.includes('class="participantes"'));
});
