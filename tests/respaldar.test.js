import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreRespaldo, sobrantes } from '../src/respaldar.js';

test('nombreRespaldo usa el día local con ceros', () => {
  assert.equal(nombreRespaldo(new Date(2026, 0, 5, 23, 59)), 'datos-2026-01-05.tar.gz');
});

test('sobrantes deja los N más recientes y no toca archivos ajenos', () => {
  const nombres = ['datos-2026-12-01.tar.gz', 'notas.txt', 'datos-2026-12-03.tar.gz', 'datos-2026-12-02.tar.gz', 'datos-2026-11-30.tar.gz'];
  assert.deepEqual(sobrantes(nombres, 2).sort(), ['datos-2026-11-30.tar.gz', 'datos-2026-12-01.tar.gz']);
  assert.deepEqual(sobrantes(nombres, 10), []);
});
