// De un enlace en cola a su ficha. Lo que ya se vio de un video (lo que más cuesta) se guarda en el propio
// elemento: si la ficha falla después, no se vuelve a pagar.
import { obtenerContenido } from './fuentes-enlace.js';
import { crearFicha } from './fichas.js';

export function crearProcesador({ descargar, ia, video, youtube }) {
  return (item) => {
    const piezas = { descargar, video: async (url) => (item.publicacion ??= await video(url)) };
    return obtenerContenido(item.url, piezas).then((contenido) => crearFicha({
      url: item.url,
      nota: item.nota,
      contenido,
      ia,
      youtube: async (url) => (item.resumenVideo ??= await youtube(url)),
      seguir: (url) => obtenerContenido(url, { descargar }),
    }));
  };
}
