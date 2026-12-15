import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { crearWhisperLocal, buscarWhisper, SIN_VOZ } from '../src/whisper-local.js';

// ejecutar falso: registra cada llamada y responde según el programa.
function falso({ salida = ' hola, mañana te mando el reporte \n', falla = null } = {}) {
  const llamadas = [];
  const ejecutar = async (programa, args) => {
    llamadas.push({ programa, args });
    if (falla === programa) throw new Error(`${programa} falló`);
    return programa === 'W' ? salida : '';
  };
  ejecutar.llamadas = llamadas;
  return ejecutar;
}

const crear = (extra = {}) => crearWhisperLocal({ modelo: '/m/ggml.bin', whisper: 'W', ffmpeg: 'F', ejecutar: falso(), ...extra });

test('convierte el audio a wav de 16 kHz mono y se lo pasa a whisper con el modelo y el idioma', async () => {
  const ejecutar = falso();
  const texto = await crear({ ejecutar, idioma: 'es' })({ ruta: '/datos/media/a.ogg' });
  assert.equal(texto, 'hola, mañana te mando el reporte');
  const [conv, trans] = ejecutar.llamadas;
  assert.equal(conv.programa, 'F');
  assert.deepEqual(conv.args.slice(0, 7), ['-v', 'error', '-y', '-i', '/datos/media/a.ogg', '-ar', '16000']);
  assert.ok(conv.args.includes('-ac') && conv.args.includes('1'));
  const wav = conv.args.at(-1);
  assert.match(wav, /\.wav$/);
  assert.equal(trans.programa, 'W');
  assert.equal(trans.args[trans.args.indexOf('-m') + 1], '/m/ggml.bin');
  assert.equal(trans.args[trans.args.indexOf('-l') + 1], 'es');
  assert.ok(trans.args.includes('-nt') && trans.args.includes('-np'));
  assert.equal(trans.args[trans.args.indexOf('-f') + 1], wav);
});

test('borra la carpeta temporal al terminar, con éxito o con error', async () => {
  const ok = falso();
  await crear({ ejecutar: ok })({ ruta: '/a.ogg' });
  assert.ok(!existsSync(ok.llamadas[0].args.at(-1)));
  const mal = falso({ falla: 'W' });
  await assert.rejects(crear({ ejecutar: mal })({ ruta: '/a.ogg' }), /W falló/);
  assert.ok(!existsSync(mal.llamadas[0].args.at(-1)));
});

test('si ffmpeg falla no llega a ejecutar whisper', async () => {
  const ejecutar = falso({ falla: 'F' });
  await assert.rejects(crear({ ejecutar })({ ruta: '/a.ogg' }), /F falló/);
  assert.equal(ejecutar.llamadas.length, 1);
});

test('quita las marcas que whisper pone al silencio y avisa si no hubo voz', async () => {
  const limpio = await crear({ ejecutar: falso({ salida: ' [BLANK_AUDIO]\n Hola.\n [Música] ' }) })({ ruta: '/a.ogg' });
  assert.equal(limpio, 'Hola.');
  assert.equal(await crear({ ejecutar: falso({ salida: '[BLANK_AUDIO]\n' }) })({ ruta: '/a.ogg' }), SIN_VOZ);
  assert.equal(await crear({ ejecutar: falso({ salida: '  \n' }) })({ ruta: '/a.ogg' }), SIN_VOZ);
});

test('junta las líneas de un audio largo en un solo texto', async () => {
  const texto = await crear({ ejecutar: falso({ salida: ' Primera frase.\n Segunda frase.\n' }) })({ ruta: '/a.ogg' });
  assert.equal(texto, 'Primera frase. Segunda frase.');
});

test('procesa solo uno a la vez por omisión, para no saturar la memoria con el modelo', async () => {
  let activos = 0; let maximo = 0;
  const ejecutar = async (programa) => {
    if (programa === 'F') return '';
    activos++; maximo = Math.max(maximo, activos);
    await new Promise((r) => setTimeout(r, 10));
    activos--;
    return 'texto';
  };
  const t = crear({ ejecutar });
  await Promise.all([1, 2, 3, 4].map(() => t({ ruta: '/a.ogg' })));
  assert.equal(maximo, 1);
});

test('con simultaneos: 2 procesa de dos en dos', async () => {
  let activos = 0; let maximo = 0;
  const ejecutar = async (programa) => {
    if (programa === 'F') return '';
    activos++; maximo = Math.max(maximo, activos);
    await new Promise((r) => setTimeout(r, 10));
    activos--;
    return 'texto';
  };
  const t = crear({ ejecutar, simultaneos: 2 });
  await Promise.all([1, 2, 3, 4].map(() => t({ ruta: '/a.ogg' })));
  assert.equal(maximo, 2);
});

test('un fallo no bloquea la cola: el siguiente audio se procesa', async () => {
  let n = 0;
  const ejecutar = async (programa) => { if (programa === 'W' && ++n === 1) throw new Error('boom'); return 'ok'; };
  const t = crear({ ejecutar });
  const [a, b] = await Promise.allSettled([t({ ruta: '/1.ogg' }), t({ ruta: '/2.ogg' })]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.value, 'ok');
});

test('buscarWhisper usa WHISPER_BIN y, si no, las rutas conocidas de Homebrew', () => {
  assert.equal(buscarWhisper({ existe: (r) => r === '/x/w', env: { WHISPER_BIN: '/x/w' } }), '/x/w');
  assert.equal(buscarWhisper({ existe: (r) => r === '/opt/homebrew/bin/whisper-cli', env: {} }), '/opt/homebrew/bin/whisper-cli');
  assert.equal(buscarWhisper({ existe: () => false, env: {} }), null);
});
