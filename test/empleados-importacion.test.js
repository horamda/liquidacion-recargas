const test = require('node:test');
const assert = require('node:assert/strict');

test('importa Operaciones y Almacén sin duplicar ni sobrescribir empleados', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.match(url.pathname, /test/);
  process.env.DATABASE_URL = url.toString();
  const { pool } = require('../src/db');
  const { migrate } = require('../src/migrate');
  const { importarEmpleados } = require('../src/importar-empleados');
  const fuente = process.env.EMPLEADOS_IMPORT_FILE
    ? JSON.parse(require('fs').readFileSync(process.env.EMPLEADOS_IMPORT_FILE, 'utf8'))
    : [[160, 'MARTIN, OSCAR'], [115, 'DE LEON, CRISTIAN'], [126, 'ROMERO, HECTOR'], [2154, 'FERNANDEZ, ROBERTO'], [2183, 'JIMENEZ, FACUNDO'], [9999, 'OPERARIO DE PRUEBA']].map(([legajo, nombre]) => ({ legajo, nombre, puesto: 'OPERARIO INTERNO (PICKEROS)', condicion: 'TEMPORARIO', activo: true, sector: 'ALMACEN' }));
  const clave = 'importacion_empleados_20261205_operaciones_almacen';
  try {
    assert.ok(fuente.length > 0);
    assert.ok(fuente.every((e) => ['OPERACIONES', 'ALMACEN'].includes(e.sector)));
    assert.ok(fuente.every((e) => Object.keys(e).sort().join() === 'activo,condicion,legajo,nombre,puesto,sector'));
    await migrate();
    await assert.rejects(importarEmpleados([{ ...fuente[0], sector: 'VENTAS' }]), /Sector/);
    await assert.rejects(importarEmpleados([fuente[0], fuente[0]]), /duplicado/);
    await importarEmpleados(fuente);
    const { rows } = await pool.query('SELECT * FROM empleados');
    for (const e of fuente) assert.equal(rows.filter((x) => x.legajo === e.legajo).length, 1);
    assert.ok(rows.some((e) => e.puesto === 'OPERARIO INTERNO (PICKEROS)'));
    const antes = rows.length;
    // Reproduce cinco personas preexistentes sin legajo y confirma la vinculación.
    await pool.query('UPDATE empleados SET legajo=NULL WHERE legajo=ANY($1::int[])', [[160,115,126,2154,2183]]);
    await pool.query('DELETE FROM config WHERE clave=$1', [clave]);
    await migrate();
    await importarEmpleados(fuente);
    const { rows: despues } = await pool.query('SELECT * FROM empleados');
    assert.equal(despues.length, antes);
    for (const legajo of [160,115,126,2154,2183]) assert.equal(despues.filter((e) => e.legajo === legajo).length, 1);
    const martin = despues.find((e) => e.legajo === 160);
    assert.equal(martin.nombre, 'MARTIN, OSCAR');
    assert.ok(martin.alias.includes('MARTIN OSCAR'));
    // Las correcciones posteriores no se revierten al reiniciar.
    await pool.query("UPDATE empleados SET nombre='NOMBRE EDITADO', activo=FALSE WHERE id=$1", [martin.id]);
    await migrate();
    assert.equal((await importarEmpleados(fuente)).omitida, true);
    const { rows: [editado] } = await pool.query('SELECT * FROM empleados WHERE id=$1', [martin.id]);
    assert.equal(editado.nombre, 'NOMBRE EDITADO');
    assert.equal(editado.activo, false);
    // Las cargas manuales posteriores aceptan altas y preservan las correcciones.
    const alta = { ...fuente[0], legajo: 999999, nombre: 'NUEVO EMPLEADO DE PRUEBA' };
    const manual = await importarEmpleados([...fuente, alta], { unaVez: false });
    assert.equal(manual.agregados, 1);
    assert.equal((await importarEmpleados([...fuente, alta], { unaVez: false })).agregados, 0);
    const { rows: [preservado] } = await pool.query('SELECT * FROM empleados WHERE id=$1', [martin.id]);
    assert.equal(preservado.nombre, 'NOMBRE EDITADO');
    assert.equal(preservado.activo, false);
    const { app } = require('../src/server');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const operario = despues.find((e) => e.puesto === 'OPERARIO INTERNO (PICKEROS)');
      const result = await fetch(`http://127.0.0.1:${server.address().port}/api/empleados/${operario.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(operario),
      });
      assert.equal(result.status, 200);
      assert.equal((await result.json()).puesto, operario.puesto);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  } finally { await pool.end(); }
});
