// Lo guardado: una ficha por enlace del chat propio. La cola abre uno a la vez, con un máximo por día,
// y se guarda en datos/ para no volver a pagar por lo ya visto.
import { readFileSync, renameSync } from 'node:fs';
import { writeFile, rename, chmod } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extraerEnlaces, abrirAMano, origenDe } from './enlaces.js';
import { diaLocal } from './fechas.js';

const MAX_INTENTOS = 3;
const MAX_FALLOS_SEGUIDOS = 3;
const PAUSA_INSTAGRAM_MS = 60_000;
const ESPERA_PROVEEDOR_MS = 60 * 60 * 1000;
const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function cargar(archivo) {
  let texto;
  try { texto = readFileSync(archivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  try {
    const lista = JSON.parse(texto);
    if (Array.isArray(lista)) return lista;
  } catch { /* se aparta abajo */ }
  renameSync(archivo, `${archivo}.corrupto`);
  return [];
}

export function crearGuardados({ archivo, leerPropios, procesar, ahora = () => new Date(), porDia = 40, pausaMs = PAUSA_INSTAGRAM_MS, esperar = (ms) => new Promise((r) => setTimeout(r, ms).unref()) }) {
  const items = new Map(cargar(archivo).map((i) => [i.id, i]));
  let cola = Promise.resolve();
  let ronda = null;
  let quietaHasta = 0;

  function persistir() {
    cola = cola.catch(() => {}).then(async () => {
      await writeFile(`${archivo}.tmp`, JSON.stringify([...items.values()]), { mode: 0o600 });
      await chmod(`${archivo}.tmp`, 0o600);
      await rename(`${archivo}.tmp`, archivo);
    });
    return cola;
  }

  const porFecha = (a, b) => String(b.enviado).localeCompare(String(a.enviado));
  const porHacer = (i) => i.estado === 'pendiente' || (i.estado === 'error' && !i.definitivo && i.intentos < MAX_INTENTOS);

  async function actualizar() {
    let nuevos = 0;
    for (const m of [...await leerPropios()].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))) {
      const nota = String(m.texto ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
      for (const url of extraerEnlaces(m.texto)) {
        const id = createHash('sha256').update(url).digest('hex').slice(0, 12);
        if (items.has(id)) continue;
        items.set(id, { id, url, enviado: m.fecha, nota, estado: abrirAMano(url) ? 'sin-abrir' : 'pendiente', intentos: 0, visto: false });
        nuevos++;
      }
    }
    if (nuevos) await persistir();
    return nuevos;
  }

  // Lo que pidió la persona va primero y no cuenta para el máximo del día.
  function siguiente(hechos) {
    const hoy = diaLocal(ahora().toISOString());
    const candidatos = [...items.values()].filter((i) => porHacer(i) && !hechos.has(i.id)).sort(porFecha);
    const pedido = candidatos.find((i) => i.pedido);
    if (pedido) return pedido;
    if (ahora().getTime() < quietaHasta) return undefined;
    if ([...items.values()].filter((i) => i.intentado === hoy && !i.pedido).length >= porDia) return undefined;
    return candidatos.find((i) => i.intentado !== hoy);
  }

  async function recorrer() {
    const hechos = new Set();
    let seguidos = 0;
    for (let item = siguiente(hechos); item && seguidos < MAX_FALLOS_SEGUIDOS; item = siguiente(hechos)) {
      hechos.add(item.id);
      // El intento se anota antes: si algo tumba el proceso, no se repite en cada arranque.
      item.intentado = diaLocal(ahora().toISOString());
      await persistir();
      let sinProveedor = false;
      try {
        const ficha = await procesar(item);
        Object.assign(item, { estado: 'listo', ficha, motivo: undefined, definitivo: undefined, publicacion: undefined, resumenVideo: undefined });
        seguidos = 0;
      } catch (e) {
        const motivo = String(e.message).slice(0, 200);
        // Sin saldo o sin clave no es culpa del enlace: no gasta intentos y la cola descansa.
        sinProveedor = e.proveedor === true;
        if (sinProveedor) {
          Object.assign(item, { estado: 'pendiente', motivo });
          quietaHasta = ahora().getTime() + ESPERA_PROVEEDOR_MS;
        } else {
          Object.assign(item, { estado: 'error', definitivo: e.definitivo === true, intentos: item.intentos + 1, motivo });
          seguidos = e.definitivo ? 0 : seguidos + 1;
        }
      }
      await persistir();
      delete item.pedido;
      if (origenDe(item.url) === 'instagram') await esperar(pausaMs);
      if (sinProveedor) break;
    }
  }

  async function cambiar(id, desde, cambios) {
    const item = items.get(id);
    if (!item || !desde(item)) return false;
    Object.assign(item, cambios);
    await persistir();
    return true;
  }
  const pedir = (id, estado) => cambiar(id, (i) => i.estado === estado, { estado: 'pendiente', intentos: 0, pedido: true });

  return {
    actualizar,
    // Una sola ronda a la vez: quien llega mientras tanto espera la misma.
    procesarPendientes: () => (ronda ??= recorrer().finally(() => { ronda = null; })),
    listar: async () => [...items.values()].sort(porFecha).map((i) => ({ ...i })),
    contar: async () => [...items.values()].filter(porHacer).length,
    marcarVisto: (id, visto) => cambiar(id, () => true, { visto: visto === true }),
    reintentar: (id) => pedir(id, 'error'),
    abrir: (id) => pedir(id, 'sin-abrir'),
    async buscar(terminos) {
      const palabras = [...new Set(terminos.map(sinAcentos).filter((t) => t.length >= 3))];
      return [...items.values()]
        .filter((i) => i.estado === 'listo')
        .map((i) => {
          const texto = sinAcentos(`${i.ficha.titulo} ${i.ficha.queEs} ${i.ficha.paraQue} ${i.url} ${i.nota}`);
          return { i, puntos: palabras.filter((t) => texto.includes(t)).length };
        })
        .filter((x) => x.puntos > 0)
        .sort((a, b) => b.puntos - a.puntos || porFecha(a.i, b.i))
        .map((x) => ({ ...x.i }));
    },
  };
}
