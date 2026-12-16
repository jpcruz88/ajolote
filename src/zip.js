// Escritor de zip mínimo (sin dependencias): nombres en UTF-8, texto comprimido con deflate y binarios
// (imágenes) tal cual. Todo en memoria: el paquete de un resumen es de unos pocos megas.
import { deflateRawSync, crc32 } from 'node:zlib';

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

function fechaDos(fecha) {
  const hora = (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | (fecha.getSeconds() >> 1);
  const dia = ((Math.max(fecha.getFullYear(), 1980) - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate();
  return { hora, dia };
}

// entradas: [{ nombre: 'carpeta/archivo.ext', datos: Buffer, comprimir?: boolean (por omisión true) }]
export function crearZip(entradas, fecha = new Date()) {
  const { hora, dia } = fechaDos(fecha);
  const locales = [];
  const centrales = [];
  let posicion = 0;
  for (const { nombre, datos, comprimir = true } of entradas) {
    if (typeof nombre !== 'string' || nombre === '' || nombre.startsWith('/') || nombre.includes('\\') || nombre.split('/').includes('..')) {
      throw new Error(`nombre de archivo no válido en el zip: ${JSON.stringify(nombre)}`);
    }
    const nombreBuf = Buffer.from(nombre, 'utf8');
    const crc = crc32(datos);
    const deflatado = comprimir && datos.length > 0 ? deflateRawSync(datos) : null;
    const usarDeflate = deflatado !== null && deflatado.length < datos.length;
    const cuerpo = usarDeflate ? deflatado : datos;
    const metodo = usarDeflate ? 8 : 0;
    const cabecera = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(metodo), u16(hora), u16(dia),
      u32(crc), u32(cuerpo.length), u32(datos.length), u16(nombreBuf.length), u16(0), nombreBuf,
    ]);
    locales.push(cabecera, cuerpo);
    centrales.push(Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(metodo), u16(hora), u16(dia),
      u32(crc), u32(cuerpo.length), u32(datos.length), u16(nombreBuf.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(posicion), nombreBuf,
    ]));
    posicion += cabecera.length + cuerpo.length;
  }
  const directorio = Buffer.concat(centrales);
  const fin = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entradas.length), u16(entradas.length),
    u32(directorio.length), u32(posicion), u16(0),
  ]);
  return Buffer.concat([...locales, directorio, fin]);
}
