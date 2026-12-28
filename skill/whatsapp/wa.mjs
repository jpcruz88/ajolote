// Comando del agente: lee los chats visibles, deja borradores y envía.
// Si el servicio corre en otro equipo (`git config ajolote.servidor` o AJOLOTE_SERVIDOR), se reenvía por ssh;
// las órdenes y los textos viajan por la entrada estándar, nunca en la línea de comandos remota.
import { readFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USO = `Uso: node wa.mjs <orden>
  chats                 chats visibles y cuáles esperan respuesta
  chat <id> [n]         últimos n mensajes (50)
  buscar <texto>        buscar en los chats visibles
  estilo <id>           cómo contesta el dueño en ese chat
  borrador <id>         deja un borrador; lee {"texto":"…","motivo":"…","responde":"…"} por la entrada
  enviar <id>           envía ya; lee {"texto":"…","responde":"…"} por la entrada
  borrar <id> <mensaje> borra para todos un mensaje tuyo (id de mensaje de «chat»)`;

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, '..', '..');

function pedido([orden, ...resto], entrada) {
  const q = (o) => `?${new URLSearchParams(o)}`;
  if (orden === 'chats') return ['GET', '/agente/chats'];
  if (orden === 'chat' && resto[0]) return ['GET', `/agente/chat${q({ chat: resto[0], n: resto[1] ?? 50 })}`];
  if (orden === 'buscar' && resto[0]) return ['GET', `/agente/buscar${q({ q: resto.join(' ') })}`];
  if (orden === 'estilo' && resto[0]) return ['GET', `/agente/estilo${q({ chat: resto[0] })}`];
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

function porSsh(servidor, carga) {
  if (servidor.startsWith('-')) throw new Error('Servidor no válido');
  const p = spawn('ssh', ['-o', 'ConnectTimeout=10', servidor, 'node resumen-whatsapp/skill/whatsapp/wa.mjs --entrada'], { stdio: ['pipe', 'inherit', 'inherit'] });
  p.on('close', (codigo) => { process.exitCode = codigo ?? 1; });
  p.stdin.end(JSON.stringify(carga));
}

async function main() {
  let args = process.argv.slice(2);
  let entrada;
  const reenviado = args[0] === '--entrada';
  if (reenviado) ({ args, entrada } = JSON.parse(await leerEntrada()));
  else entrada = ['borrador', 'enviar'].includes(args[0]) ? await leerEntrada() : '';
  const [metodo, ruta, cuerpo] = pedido(args, entrada);
  const servidor = reenviado ? '' : servidorRemoto();
  if (servidor) return porSsh(servidor, { args, entrada });
  // Del .env del servicio solo se miran el puerto y la carpeta de datos.
  const env = await readFile(join(raiz, '.env'), 'utf8').catch(() => '');
  const deEnv = (nombre) => env.match(new RegExp(`^${nombre}=(.+)$`, 'm'))?.[1].trim();
  const carpeta = resolve(raiz, deEnv('DATOS_DIR') ?? 'datos');
  const clave = (await readFile(process.env.AJOLOTE_CLAVE_ARCHIVO ?? join(carpeta, 'clave-agente'), 'utf8')).trim();
  const r = await fetch(`${process.env.AJOLOTE_URL ?? `http://127.0.0.1:${deEnv('PUERTO') ?? 3100}`}${ruta}`, {
    method: metodo,
    headers: { 'x-clave-agente': clave, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error ?? `El servicio respondió ${r.status}`);
  console.log(JSON.stringify(datos, null, 1));
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
