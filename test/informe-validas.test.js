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
    if (sql.includes('AS salidas_camiones')) {
      assert.deepEqual(args.slice(0, 2), ['2026-12-01', '2027-01-01']);
      assert.match(sql, /NOT r\.eliminada_en_planilla/);
      assert.match(sql, /r\.validas = \$3/);
      assert.doesNotMatch(sql, /JOIN/);
      return { rows: [{ salidas_camiones: filas.filter((r) => args[2] === 'AMBOS' || r.validas === args[2]).length }] };
    }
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
  assert.equal(real.totales.salidas_camiones, 1);
  assert.equal(simulado.totales.salidas_camiones, 1);
  assert.equal(ambos.totales.salidas_camiones, 3);
  assert.match(informeHTML(simulado), /S — Simulado/);
  await assert.rejects(informeMensual(2026,12,'otro'), /VALIDAS/);
});

test('salidas independientes de tripulantes y vínculos; PDF sin decimales conserva valores exactos', async (t) => {
  t.mock.method(pool, 'query', async (sql, args) => {
    if (sql.includes('AS salidas_camiones')) {
      assert.deepEqual(args, ['2027-01-01', '2027-02-01', 'AMBOS']);
      return { rows: [{ salidas_camiones: 2 }] };
    }
    if (sql.includes('FROM recarga_personas')) return { rows: [
      { empleado_id: 1, nombre: 'Chofer', puesto: 'CHOFER', rol: 'CHOFER', liquidacion_id: 1, importe_liq: 1234.56 },
      { empleado_id: 2, nombre: 'Ayudante', puesto: 'AYUDANTE', rol: 'AYUDANTE', liquidacion_id: 1, importe_liq: 100.25 },
      { empleado_id: null, nombre_planilla: 'Sin vincular', rol: 'AYUDANTE' },
    ] };
    return { rows: [{ rol: 'CHOFER', condicion: 'FIJO', importe: 1234.56 }] };
  });
  const informe = await informeMensual(2027, 1);
  assert.equal(informe.totales.salidas_camiones, 2);
  assert.equal(informe.totales.total, 1334.81);
  assert.equal(informe.sin_vincular.length, 1);
  const html = informeHTML(informe);
  assert.match(html, /Salidas de camiones: 2/);
  assert.match(html, /\$ 1\.335/);
  assert.match(html, /\$ 1\.235/);
  assert.doesNotMatch(html, /\$ [\d.]+,\d{2}/);
});
