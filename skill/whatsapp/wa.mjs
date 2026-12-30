// Comando del agente: lee los chats visibles, deja borradores y envía.
// Si el servicio corre en otro equipo (`git config ajolote.servidor` o AJOLOTE_SERVIDOR), se reenvía por ssh;
// las órdenes y los textos viajan por la entrada estándar, nunca en la línea de comandos remota.
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USO = `Uso: node wa.mjs <orden>
  chats                 chats visibles y cuáles esperan respuesta
  chat <id> [n]         últimos n mensajes (50)
  buscar <texto>        buscar en los chats visibles
  estilo <id>           cómo contesta el dueño en ese chat
  imagen <id> <mensaje> guarda la imagen de un mensaje y dice en qué archivo quedó
  borrador <id>         deja un borrador; lee {"texto":"…","motivo":"…","responde":"…"} por la entrada
  enviar <id>           envía ya; lee {"texto":"…","responde":"…"} por la entrada
  borrar <id> <mensaje> borra para todos un mensaje tuyo (id de mensaje de «chat»)
  ordenes               se queda hasta que el dueño escriba «@Gandalf …» en un chat visible
  esperar <id> [desde]  se queda hasta que alguien conteste (para dejarlo en segundo plano)`;

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, '..', '..');

function pedido([orden, ...resto], entrada) {
  const q = (o) => `?${new URLSearchParams(o)}`;
  if (orden === 'chats') return ['GET', '/agente/chats'];
  if (orden === 'chat' && resto[0]) return ['GET', `/agente/chat${q({ chat: resto[0], n: resto[1] ?? 50 })}`];
  if (orden === 'buscar' && resto[0]) return ['GET', `/agente/buscar${q({ q: resto.join(' ') })}`];
  if (orden === 'estilo' && resto[0]) return ['GET', `/agente/estilo${q({ chat: resto[0] })}`];
  if (orden === 'ordenes' || orden === 'ordenes-ahora') return ['POST', '/agente/ordenes', {}];
  if (orden === 'imagen' && resto[1]) return ['GET', `/agente/imagen${q({ chat: resto[0], mensaje: resto[1] })}`];
  if (orden === 'borrar' && resto[1]) return ['POST', '/agente/borrar', { chat: resto[0], mensaje: resto[1] }];
  if ((orden === 'borrador' || orden === 'enviar') && resto[0]) {
    const { texto, motivo, responde } = JSON.parse(entrada);
    return ['POST', `/agente/${orden}`, { chat: resto[0], texto, motivo, responde }];
  }
  throw new Error(USO);
}

function servidorRemoto() {
  if (process.env.AJOLOTE_SERVIDOR !== undefined) return process.env.AJOLOTE_SERVIDOR;
  try { return execFileSync('git', ['-C', raiz, 'config', '--get', 'ajolote.servidor'], { encoding: 'utf8' }).trim(); } catch { return ''; }
}

async function leerEntrada() {
  if (process.stdin.isTTY) return '';
  let texto = '';
  for await (const trozo of process.stdin.setEncoding('utf8')) texto += trozo;
  return texto;
}

// La imagen llega en base64 y se guarda en este equipo, que es donde el agente puede abrirla.
async function guardarImagen({ mimetype, datos, descripcion }) {
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mimetype] ?? 'bin';
  const archivo = join(await mkdtemp(join(tmpdir(), 'ajolote-imagen-')), `imagen.${extension}`);
  await writeFile(archivo, Buffer.from(datos, 'base64'), { mode: 0o600 });
  console.log(JSON.stringify({ archivo, descripcion }, null, 1));
}

// Sin `capturar`, la salida del otro equipo pasa directa; con `capturar`, se devuelve ya leída.
function porSsh(servidor, carga, capturar) {
  if (servidor.startsWith('-')) throw new Error('Servidor no válido');
  const p = spawn('ssh', ['-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=60', servidor, 'node resumen-whatsapp/skill/whatsapp/wa.mjs --entrada'], { stdio: ['pipe', capturar ? 'pipe' : 'inherit', 'inherit'] });
  let salida = '';
  p.stdout?.setEncoding('utf8').on('data', (d) => { salida += d; });
  p.stdin.end(JSON.stringify(carga));
  return new Promise((resolver, rechazar) => p.on('close', (codigo) => {
    process.exitCode = codigo ?? 1;
    if (!capturar) return resolver();
    if (codigo !== 0) return rechazar(new Error('No se pudo consultar el otro equipo'));
    process.exitCode = 0;
    resolver(JSON.parse(salida));
  }));
}

// Espera órdenes del dueño. Cada vuelta es una consulta corta: si se corta la conexión, no se pierde ninguna.
async function esperarOrdenes(consultar) {
  const cada = Number(process.env.AJOLOTE_INTERVALO_MS ?? 20_000);
  const limite = Date.now() + Number(process.env.AJOLOTE_ESPERA_MS ?? 12 * 60 * 60 * 1000);
  let fallos = 0;
  for (;;) {
    try {
      const r = await consultar();
      fallos = 0;
      if (r.ordenes.length > 0) return r;
    } catch (e) {
      if (e.estado === 401 || e.estado === 404 || ++fallos >= 30) throw e;
    }
    if (Date.now() >= limite) return { ordenes: [], nota: 'Sin órdenes en el tiempo de espera' };
    await new Promise((r) => setTimeout(r, cada));
  }
}

// Vigila un chat hasta que escriba alguien más después de `desde` (o de tu último mensaje).
async function esperar(consultar, desde) {
  const cada = Number(process.env.AJOLOTE_INTERVALO_MS ?? 20_000);
  const limite = Date.now() + Number(process.env.AJOLOTE_ESPERA_MS ?? 12 * 60 * 60 * 1000);
  let marca = desde;
  let anteriores = 0;
  for (;;) {
    let mensajes = null;
    try {
      ({ mensajes } = await consultar());
    } catch (e) {
      // El servicio se reinicia al desplegar: solo un «no puedes» termina la espera.
      if (e.estado === 401 || e.estado === 404) throw e;
    }
    if (mensajes) {
      marca ??= mensajes.findLast((m) => m.quien === 'Yo')?.id ?? mensajes.at(-1)?.id;
      const nuevos = mensajes.slice(mensajes.findIndex((m) => m.id === marca) + 1).filter((m) => m.quien !== 'Yo');
      // La gente escribe en varios mensajes: se entrega cuando deja de llegar.
      if (nuevos.length && nuevos.length === anteriores) return { nuevos, ultimo: nuevos.at(-1).id };
      anteriores = nuevos.length;
    }
    if (Date.now() >= limite) return { nuevos: [], ultimo: marca ?? null, nota: 'Nadie contestó en el tiempo de espera' };
    await new Promise((r) => setTimeout(r, cada));
  }
}

async function main() {
  let args = process.argv.slice(2);
  let entrada;
  const reenviado = args[0] === '--entrada';
  if (reenviado) ({ args, entrada } = JSON.parse(await leerEntrada()));
  else entrada = ['borrador', 'enviar'].includes(args[0]) ? await leerEntrada() : '';
  const espera = args[0] === 'esperar' && args[1];
  const [metodo, ruta, cuerpo] = pedido(espera ? ['chat', args[1], '200'] : args, entrada);
  const servidor = reenviado ? '' : servidorRemoto();
  if (servidor && args[0] === 'ordenes') {
    const r = await esperarOrdenes(() => porSsh(servidor, { args: ['ordenes-ahora'], entrada: '' }, true));
    return console.log(JSON.stringify(r, null, 1));
  }
  if (servidor && args[0] === 'imagen') return guardarImagen(await porSsh(servidor, { args, entrada }, true));
  if (servidor) return porSsh(servidor, { args, entrada });
  // Del .env del servicio solo se miran el puerto y la carpeta de datos.
  const env = await readFile(join(raiz, '.env'), 'utf8').catch(() => '');
  const deEnv = (nombre) => env.match(new RegExp(`^${nombre}=(.+)$`, 'm'))?.[1].trim();
  const carpeta = resolve(raiz, deEnv('DATOS_DIR') ?? 'datos');
  const clave = (await readFile(process.env.AJOLOTE_CLAVE_ARCHIVO ?? join(carpeta, 'clave-agente'), 'utf8')).trim();
  const consultar = async () => {
    const r = await fetch(`${process.env.AJOLOTE_URL ?? `http://127.0.0.1:${deEnv('PUERTO') ?? 3100}`}${ruta}`, {
      method: metodo,
      headers: { 'x-clave-agente': clave, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const datos = await r.json();
    if (!r.ok) throw Object.assign(new Error(datos.error ?? `El servicio respondió ${r.status}`), { estado: r.status });
    return datos;
  };
  const respuesta = await (espera ? esperar(consultar, args[2]) : args[0] === 'ordenes' ? esperarOrdenes(consultar) : consultar());
  // Reenviado desde otro equipo: los bytes viajan tal cual y los guarda quien preguntó.
  if (args[0] === 'imagen' && !reenviado) return guardarImagen(respuesta);
  console.log(JSON.stringify(respuesta, null, 1));
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
