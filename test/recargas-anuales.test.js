const test = require('node:test');
const assert = require('node:assert/strict');
const { informeAnual } = require('../src/recargas-anuales');

test('informe anual arma los doce meses por empleado y totaliza sin mezclar homónimos', async () => {
  const client = { query: async (sql, args) => {
    assert.deepEqual(args, ['2026-01-01', '2027-01-01', 'R']);
    assert.match(sql, /NOT r\.eliminada_en_planilla/);
    assert.match(sql, /r\.validas = \$3/);
    return { rows: [
      { empleado_id: 1, legajo: 10, nombre: 'Juan', mes: 1, cantidad: 2 },
      { empleado_id: 1, legajo: 10, nombre: 'Juan', mes: 12, cantidad: 3 },
      { empleado_id: 2, legajo: 11, nombre: 'Juan', mes: 12, cantidad: 4 },
      { empleado_id: 3, legajo: null, nombre: 'Ana', mes: null, cantidad: null },
    ] };
  } };
  const inf = await informeAnual(2026, ' r ', client);
  assert.equal(inf.filas.length, 3);
  assert.deepEqual(inf.filas[0].meses, [2,0,0,0,0,0,0,0,0,0,0,3]);
  assert.equal(inf.filas[0].total, 5);
  assert.equal(inf.filas[1].total, 4);
  assert.deepEqual(inf.filas[2].meses, Array(12).fill(0));
  assert.equal(inf.filas[2].total, 0);
  assert.deepEqual(inf.totales, { meses: [2,0,0,0,0,0,0,0,0,0,0,7], total: 9 });
});

test('informe anual vacío y validación antes de consultar', async () => {
  let consultas = 0;
  const client = { query: async () => { consultas++; return { rows: [] }; } };
  for (const anio of [NaN, 0, 2026.5, 10000]) await assert.rejects(informeAnual(anio, 'AMBOS', client), /Año/);
  await assert.rejects(informeAnual(2026, 'otro', client), /VALIDAS/);
  assert.equal(consultas, 0);
  const inf = await informeAnual(2026, undefined, client);
  assert.deepEqual(inf.filas, []);
  assert.deepEqual(inf.totales, { meses: Array(12).fill(0), total: 0 });
  assert.equal(inf.validas, 'AMBOS');
});
