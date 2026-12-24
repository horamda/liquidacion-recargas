const test = require('node:test');
const assert = require('node:assert/strict');
const { informeAnual } = require('../src/recargas-anuales');

test('filtro de sucursal parametrizado y validado antes de consultar', async () => {
  let consultas = 0;
  const client = { query: async (sql, args) => {
    consultas++;
    assert.match(sql, /\(\$4::int IS NULL OR r\.sucursal_id = \$4\)/);
    assert.deepEqual(args, ['2026-12-01', '2028-01-01', 'S', 2]);
    return { rows: [{ empleado_id: 1, nombre: 'Juan', anio: 2027, mes: 1, cantidad: 3 }] };
  } };
  for (const sucursal of ['abc', -1, 0, 1.5]) {
    await assert.rejects(informeAnual(2027, 'S', sucursal, client), /Sucursal/);
  }
  assert.equal(consultas, 0);
  const inf = await informeAnual(2027, 'S', '2', client);
  assert.equal(inf.sucursal_id, 2);
  assert.equal(inf.totales.total, 3);
  assert.equal(inf.filas[0].meses[1], 3);
});

test('informe anual arma meses consecutivos por empleado y totaliza sin mezclar homónimos', async () => {
  const client = { query: async (sql, args) => {
    assert.deepEqual(args, ['2026-12-01', '2028-01-01', 'R', null]);
    assert.match(sql, /NOT r\.eliminada_en_planilla/);
    assert.match(sql, /r\.validas = \$3/);
    return { rows: [
      { empleado_id: 1, legajo: 10, nombre: 'Juan', anio: 2027, mes: 1, cantidad: 2 },
      { empleado_id: 1, legajo: 10, nombre: 'Juan', anio: 2026, mes: 12, cantidad: 3 },
      { empleado_id: 2, legajo: 11, nombre: 'Juan', anio: 2026, mes: 12, cantidad: 4 },
      { empleado_id: 3, legajo: null, nombre: 'Ana', mes: null, cantidad: null },
    ] };
  } };
  const inf = await informeAnual(2027, ' r ', null, client);
  assert.equal(inf.filas.length, 3);
  assert.deepEqual(inf.periodos.slice(0, 2), [{ anio: 2026, mes: 12 }, { anio: 2027, mes: 1 }]);
  assert.deepEqual(inf.periodos.at(-1), { anio: 2027, mes: 12 });
  assert.deepEqual(inf.filas[0].meses, [3,2,0,0,0,0,0,0,0,0,0,0,0]);
  assert.equal(inf.filas[0].total, 5);
  assert.equal(inf.filas[1].total, 4);
  assert.deepEqual(inf.filas[2].meses, Array(13).fill(0));
  assert.equal(inf.filas[2].total, 0);
  assert.deepEqual(inf.totales, { meses: [7,2,0,0,0,0,0,0,0,0,0,0,0], total: 9 });
});

test('informe anual vacío y validación antes de consultar', async () => {
  let consultas = 0;
  const client = { query: async () => { consultas++; return { rows: [] }; } };
  for (const anio of [NaN, 0, 2025, 2026.5, 10000]) await assert.rejects(informeAnual(anio, 'AMBOS', null, client), /Año/);
  await assert.rejects(informeAnual(2026, 'otro', null, client), /VALIDAS/);
  assert.equal(consultas, 0);
  const inf = await informeAnual(2026, undefined, null, client);
  assert.deepEqual(inf.filas, []);
  assert.deepEqual(inf.totales, { meses: [0], total: 0 });
  assert.equal(inf.validas, 'AMBOS');
});


test('2026 comienza en diciembre y limita el padrón a choferes y ayudantes', async () => {
  const client = { query: async (sql, args) => {
    assert.deepEqual(args, ['2026-12-01', '2027-01-01', 'AMBOS', null]);
    assert.match(sql, /WHERE UPPER\(TRIM\(e\.puesto\)\) IN \('CHOFER', 'AYUDANTE'\)/);
    return { rows: [{ empleado_id: 1, nombre: 'Juan', anio: 2026, mes: 12, cantidad: 5 }] };
  } };
  const inf = await informeAnual(2026, undefined, null, client);
  assert.deepEqual(inf.totales.meses, [5]);
  assert.equal(inf.totales.total, 5);
});
