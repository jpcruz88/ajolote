// Los documentos (PDF, hojas, texto) se guardan y el agente puede abrirlos. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Almacen } from '../src/almacen.js';
import { crearBorradores } from '../src/borradores.js';
import { crearMarcas } from '../src/preguntar.js';
import { crearApiAgente } from '../src/api-agente.js';
import { crearManejador } from '../src/servidor.js';
import { parsearEventoEvolution } from '../src/parse.js';

const A = '55000001@s.whatsapp.net';

const evento = (message, id = 'DOC1') => ({
  event: 'messages.upsert',
  data: { key: { remoteJid: A, fromMe: false, id }, pushName: 'Ana', messageTimestamp: 1762646400, message },
});
const pdf = { fileName: 'Informe mensual.pdf', mimetype: 'application/pdf' };

test('un documento se guarda con su nombre y su comentario', () => {
  const m = parsearEventoEvolution(evento({ documentMessage: pdf }));
  assert.equal(m.tipo, 'documento');
  assert.equal(m.texto, '[documento: Informe mensual.pdf]');
  assert.equal(m.mediaId, 'DOC1');
  assert.equal(m.archivoNombre, 'Informe mensual.pdf');

  const comentado = parsearEventoEvolution(evento({ documentWithCaptionMessage: { message: { documentMessage: { ...pdf, caption: 'para la junta' } } } }));
  assert.equal(comentado.texto, '[documento: Informe mensual.pdf] para la junta');
});

test('el archivo llega a disco y el agente lo ve en el chat y lo puede descargar', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'documentos-'));
  try {
    const almacen = new Almacen({ dir, vigilados: { todos: true, esVigilado: async () => true } });
    const manejar = crearManejador({ almacen, secreto: 'S' });
    const cuerpo = evento({ documentMessage: pdf, base64: Buffer.from('contenido-del-pdf').toString('base64') });
    await manejar({ metodo: 'POST', ruta: '/webhook/evolution', cabeceras: { apikey: 'S' }, cuerpo });

    const marcas = crearMarcas({ archivo: join(dir, 'agente-chats.json') });
    await marcas.marcar(A, true);
    const api = crearApiAgente({ almacen, marcas, borradores: crearBorradores({ archivo: join(dir, 'b.json') }), nombreDe: async () => 'Ana', clave: async () => 'k' });
    const pedir = (ruta, consulta) => api({ metodo: 'GET', ruta, consulta: new URLSearchParams(consulta).toString(), cabeceras: { 'x-clave-agente': 'k' } });

    const [m] = (await pedir('/agente/chat', { chat: A })).cuerpo.mensajes;
    assert.equal(m.texto, '[documento: Informe mensual.pdf]');
    const r = await pedir('/agente/imagen', { chat: A, mensaje: 'DOC1' });
    assert.equal(r.estado, 200);
    assert.equal(Buffer.from(r.cuerpo.datos, 'base64').toString(), 'contenido-del-pdf');
    assert.equal(r.cuerpo.nombre, 'Informe mensual.pdf');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('wa.mjs archivo lo deja en disco con su extensión', async () => {
  const servidor = createServer((req, res) => res.end(JSON.stringify({ mimetype: 'text/markdown', nombre: '../../reglas.md', datos: Buffer.from('# reglas').toString('base64') })));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const dir = await mkdtemp(join(tmpdir(), 'wa-doc-'));
  try {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(join(dir, 'clave'), 'k');
    const env = { ...process.env, GANDALF_SERVIDOR: '', GANDALF_URL: `http://127.0.0.1:${servidor.address().port}`, GANDALF_CLAVE_ARCHIVO: join(dir, 'clave') };
    const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../skill/whatsapp/wa.mjs', import.meta.url)), 'archivo', A, 'DOC1'], { env });
    const { archivo } = JSON.parse(stdout);
    assert.equal(extname(archivo), '.md');
    assert.equal(await readFile(archivo, 'utf8'), '# reglas');
    await rm(join(archivo, '..'), { recursive: true, force: true });
  } finally {
    servidor.close();
    await rm(dir, { recursive: true, force: true });
  }
});
