// Mantiene la imagen de Evolution al día. Los parches (2.3.7 a 2.3.8) se aplican solos y, si Evolution
// no vuelve a responder, se regresa a la versión anterior. Un cambio menor o mayor (2.4.0, 3.0.0) solo avisa:
// puede cambiar la API que usa esta app.
const IMAGEN = /(evoapicloud\/evolution-api:v)(\d+\.\d+\.\d+)/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

export function etiquetaActual(compose) {
  return IMAGEN.exec(compose)?.[2] ?? null;
}

export function cambiarEtiqueta(compose, nueva) {
  return compose.replace(IMAGEN, `$1${nueva}`);
}

// 'parche': mismo mayor.menor y número de parche más alto. 'manual': mayor.menor más alto. Si no, 'al-dia'.
export function decidir(actual, ultima) {
  const a = VERSION.exec(actual);
  const u = VERSION.exec(ultima);
  if (!a || !u) return 'al-dia';
  const [am, an, ap] = a.slice(1).map(Number);
  const [um, un, up] = u.slice(1).map(Number);
  if (um > am || (um === am && un > an)) return 'manual';
  if (um === am && un === an && up > ap) return 'parche';
  return 'al-dia';
}

export async function actualizar({ leerCompose, escribirCompose, ultimaVersion, existeImagen, ejecutar, esperarListo, avisar, log = () => {} }) {
  const original = await leerCompose();
  const actual = etiquetaActual(original);
  if (!actual) throw new Error('No encontré la imagen de Evolution en docker-compose.yml');
  const ultima = String(await ultimaVersion()).replace(/^v/, '');
  const decision = decidir(actual, ultima);
  if (decision === 'al-dia') {
    log(`Evolution ${actual} está al día`);
    return 'al-dia';
  }
  if (decision === 'manual') {
    avisar(`Evolution ${ultima} disponible (tienes ${actual}). Cambia la versión menor o mayor a mano y repite la prueba manual.`);
    return 'manual';
  }
  if (!(await existeImagen(ultima))) {
    log(`Evolution ${ultima} aún no tiene imagen publicada; se reintenta en la próxima revisión`);
    return 'sin-imagen';
  }
  await escribirCompose(cambiarEtiqueta(original, ultima));
  let listo = false;
  try {
    await ejecutar(['pull', 'evolution-api']);
    await ejecutar(['up', '-d', 'evolution-api']);
    listo = await esperarListo();
  } catch (e) {
    log(`falló la actualización: ${e.message}`);
  }
  if (listo) {
    log(`Evolution actualizado de ${actual} a ${ultima}`);
    return 'actualizado';
  }
  await escribirCompose(original);
  await ejecutar(['up', '-d', 'evolution-api']).catch((e) => log(`no se pudo recrear la versión anterior: ${e.message}`));
  avisar(`Evolution ${ultima} no arrancó bien; volví a ${actual}.`);
  return 'revertido';
}

// Sube el cambio del compose y nada más: ni archivos preparados a mano ni commits que aún no se habían subido.
export async function publicarCompose({ git }) {
  const pendientes = (await git(['rev-list', '--count', '@{u}..HEAD'])).trim();
  await git(['commit', '-m', 'chore(evolution): subir la imagen a la última versión (automático)', '--', 'docker-compose.yml']);
  if (pendientes !== '0') return 'sin-subir';
  await git(['push']);
  return 'subido';
}

// Antes de actualizar: si el compose ya tenía cambios sin subir, el commit automático los publicaría.
export async function composeSinCambios({ git }) {
  return (await git(['status', '--porcelain', '--', 'docker-compose.yml'])).trim() === '';
}
