// Comando del agente: lee los chats visibles, deja borradores y envía.
// Si el servicio corre en otro equipo (`git config gandalf.servidor` o GANDALF_SERVIDOR), se reenvía por ssh;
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
  archivo <id> <mensaje> guarda un documento (PDF, texto…) y dice en qué archivo quedó
  stickers              nombres de los stickers disponibles
  sticker <id> <nombre> [mensaje]  manda un sticker, citando si das el mensaje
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
  if ((orden === 'imagen' || orden === 'archivo') && resto[1]) return ['GET', `/agente/imagen${q({ chat: resto[0], mensaje: resto[1] })}`];
  if (orden === 'stickers') return ['GET', '/agente/stickers'];
  if (orden === 'sticker' && resto[1]) return ['POST', '/agente/sticker', { chat: resto[0], sticker: resto[1], responde: resto[2] }];
  if (orden === 'borrar' && resto[1]) return ['POST', '/agente/borrar', { chat: resto[0], mensaje: resto[1] }];
  if ((orden === 'borrador' || orden === 'enviar') && resto[0]) {
    const { texto, motivo, responde } = JSON.parse(entrada);
    return ['POST', `/agente/${orden}`, { chat: resto[0], texto, motivo, responde }];
  }
  throw new Error(USO);
}

function servidorRemoto() {
  if (process.env.GANDALF_SERVIDOR !== undefined) return process.env.GANDALF_SERVIDOR;
  try { return execFileSync('git', ['-C', raiz, 'config', '--get', 'gandalf.servidor'], { encoding: 'utf8' }).trim(); } catch { return ''; }
}

async function leerEntrada() {
  if (process.stdin.isTTY) return '';
  let texto = '';
  for await (const trozo of process.stdin.setEncoding('utf8')) texto += trozo;
  return texto;
}

// La imagen llega en base64 y se guarda en este equipo, que es donde el agente puede abrirla.
async function guardarImagen({ mimetype, datos, descripcion, nombre }) {
  // Del nombre original solo se toma la extensión: nunca decide dónde se escribe.
  const extension = /\.([a-z0-9]{1,8})$/i.exec(nombre ?? '')?.[1].toLowerCase() ?? { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mimetype] ?? 'bin';
  const archivo = join(await mkdtemp(join(tmpdir(), 'gandalf-imagen-')), `${nombre ? 'documento' : 'imagen'}.${extension}`);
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
  const cada = Number(process.env.GANDALF_INTERVALO_MS ?? 20_000);
  const limite = Date.now() + Number(process.env.GANDALF_ESPERA_MS ?? 12 * 60 * 60 * 1000);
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

// Vigila un chat hasta que escriba alguien más después de `desde` (o de tu último mensaje), o hasta que el
// dueño dé una orden. Como en «ordenes», cada vuelta es una consulta corta: nada queda corriendo en otro equipo.
async function esperar(consultar, desde) {
  const cada = Number(process.env.GANDALF_INTERVALO_MS ?? 20_000);
  const limite = Date.now() + Number(process.env.GANDALF_ESPERA_MS ?? 12 * 60 * 60 * 1000);
  let marca = desde;
  let anteriores = 0;
  let fallos = 0;
  for (;;) {
    let mensajes = null;
    let ordenes = [];
    try {
      ({ mensajes, ordenes = [] } = await consultar());
      fallos = 0;
    } catch (e) {
      // El servicio se reinicia al desplegar: solo un «no puedes», o diez minutos sin respuesta, terminan la espera.
      if (e.estado === 401 || e.estado === 404 || ++fallos >= 30) throw e;
    }
    if (mensajes) {
      marca ??= mensajes.findLast((m) => m.quien === 'Yo')?.id ?? mensajes.at(-1)?.id;
      const nuevos = mensajes.slice(mensajes.findIndex((m) => m.id === marca) + 1).filter((m) => m.quien !== 'Yo');
      // Las órdenes ya quedaron entregadas: se devuelven en el acto, con lo que haya llegado.
      if (ordenes.length > 0) return { ordenes, nuevos, ultimo: nuevos.at(-1)?.id ?? marca ?? null };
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
  const unaVuelta = args[0] === 'esperar-ahora' && args[1];
  // Reenviado desde otro equipo nunca se queda esperando: si la conexión se corta, quedaría huérfano.
  if (reenviado && (espera || args[0] === 'ordenes')) throw new Error('Actualiza la skill en el equipo del agente');
  const [metodo, ruta, cuerpo] = pedido(espera || unaVuelta ? ['chat', args[1], '200'] : args, entrada);
  const servidor = reenviado ? '' : servidorRemoto();
  const remoto = (orden) => porSsh(servidor, { args: orden, entrada: '' }, true);
  if (servidor && args[0] === 'ordenes') {
    return imprimir(await esperarOrdenes(() => remoto(['ordenes-ahora'])));
  }
  if (servidor && espera) {
    return imprimir(await esperar(async () => {
      const r = await remoto(['esperar-ahora', args[1]]);
      if (r.fatal) throw Object.assign(new Error(r.fatal), { estado: 404 });
      return r;
    }, args[2]));
  }
  if (servidor && ['imagen', 'archivo'].includes(args[0])) return guardarImagen(await porSsh(servidor, { args, entrada }, true));
  if (servidor) return porSsh(servidor, { args, entrada });
  const pedirA = await cliente();
  const consultar = () => pedirA(metodo, ruta, cuerpo);
  // El chat y, de paso, las órdenes pendientes. Si el chat falla no se tocan las órdenes.
  const conOrdenes = async () => {
    const { mensajes } = await consultar();
    const { ordenes = [] } = await pedirA('POST', '/agente/ordenes', { chat: args[1] }).catch(() => ({}));
    return { mensajes, ordenes };
  };
  if (unaVuelta) {
    return imprimir(await conOrdenes().catch((e) => {
      if (e.estado === 401 || e.estado === 404) return { fatal: e.message };
      throw e;
    }));
  }
  const respuesta = await (espera ? esperar(conOrdenes, args[2]) : args[0] === 'ordenes' ? esperarOrdenes(consultar) : consultar());
  // Reenviado desde otro equipo: los bytes viajan tal cual y los guarda quien preguntó.
  if (['imagen', 'archivo'].includes(args[0]) && !reenviado) return guardarImagen(respuesta);
  imprimir(respuesta);
}

const imprimir = (r) => console.log(JSON.stringify(r, null, 1));

// Pide al servicio de este equipo. Del .env solo se miran el puerto y la carpeta de datos.
async function cliente() {
  const env = await readFile(join(raiz, '.env'), 'utf8').catch(() => '');
  const deEnv = (nombre) => env.match(new RegExp(`^${nombre}=(.+)$`, 'm'))?.[1].trim();
  const carpeta = resolve(raiz, deEnv('DATOS_DIR') ?? 'datos');
  const clave = (await readFile(process.env.GANDALF_CLAVE_ARCHIVO ?? join(carpeta, 'clave-agente'), 'utf8')).trim();
  return async (metodo, ruta, cuerpo) => {
    const r = await fetch(`${process.env.GANDALF_URL ?? `http://127.0.0.1:${deEnv('PUERTO') ?? 3100}`}${ruta}`, {
      method: metodo,
      headers: { 'x-clave-agente': clave, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const datos = await r.json();
    if (!r.ok) throw Object.assign(new Error(datos.error ?? `El servicio respondió ${r.status}`), { estado: r.status });
    return datos;
  };
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
