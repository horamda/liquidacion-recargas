const test = require('node:test');
const assert = require('node:assert/strict');
const { parsearFilas } = require('../src/planilla');
const { informeMensual } = require('../src/liquidacion');
const { informeHTML } = require('../src/impresion');
const { pool } = require('../src/db');

test('lee VALIDAS con espacios, minúsculas y encabezado acentuado; admite planillas anteriores', () => {
  const header = 'FECHA,CHOFER,AYUDANTE1,AYUDANTE2,Válidas\n';
  assert.deepEqual(parsearFilas(header+'4/12/2026,Juan,,, r \n5/12/2026,Juan,,,s\n').map((r) => r.validas), ['R','S']);
  assert.equal(parsearFilas('FECHA,CHOFER,AYUDANTE1,AYUDANTE2\n4/12/2026,Juan,,')[0].validas, '');
  assert.equal(parsearFilas('FECHA,CHOFER,AYUDANTE1,AYUDANTE2,Validar\n4/12/2026,Juan,,, S ')[0].validas, 'S');
});

test('informe filtra cantidades e importes y conserva la clasificación en PDF', async (t) => {
  const base = {empleado_id:1,legajo:1,nombre:'Juan',puesto:'CHOFER',condicion:'FIJO',rol:'CHOFER',fecha:'2026-12-04'};
  const filas = [{...base,validas:'R',liquidacion_id:1,importe_liq:200}, {...base,validas:'S'}, {...base,validas:''}];
  t.mock.method(pool, 'query', async (sql, args) => {
    if (sql.includes('FROM recarga_personas')) {
      assert.match(sql, /r\.validas = \$3/);
      return {rows:filas.filter((r) => args[2]==='AMBOS' || r.validas===args[2])};
    }
    return {rows:[{anio:2026,mes:12,rol:'CHOFER',condicion:'FIJO',importe:100}]};
  });
  const real=await informeMensual(2026,12,'R');
  const simulado=await informeMensual(2026,12,'s');
  const ambos=await informeMensual(2026,12);
  assert.equal(real.totales.total,200);
  assert.equal(real.totales.cant_chofer,1);
  assert.equal(simulado.totales.total,100);
  assert.equal(ambos.totales.total,400);
  assert.equal(ambos.totales.cant_chofer,3);
  assert.match(informeHTML(simulado), /S — Simulado/);
  await assert.rejects(informeMensual(2026,12,'otro'), /VALIDAS/);
});
