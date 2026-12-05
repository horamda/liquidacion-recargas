const test = require('node:test');
const assert = require('node:assert/strict');

test('otros conceptos: circuito completo en PostgreSQL de prueba', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.match(url.pathname, /test/, 'Usar exclusivamente una base de prueba');
  process.env.DATABASE_URL = url.toString();
  const { pool } = require('../src/db');
  const { migrate } = require('../src/migrate');
  const otros = require('../src/otros');
  const liq = require('../src/liquidacion');
  const recibos = require('../src/recibos');
  try {
    await migrate();
    await migrate(); // La migración se puede repetir en cada despliegue.
    const { rows: [e] } = await pool.query("SELECT id FROM empleados WHERE legajo=58");
    const base = { fecha: '2026-12-03', empleado_id: e.id, sucursal_id: 1, concepto: 'Mano a mano', importe: 40000 };
    assert.throws(() => otros.validar({ ...base, fecha: '2026-02-30' }), /Fecha/);
    assert.throws(() => otros.validar({ ...base, importe: Infinity }), /Importe/);
    assert.throws(() => otros.validar({ ...base, concepto: ' ' }), /concepto/);
    await assert.rejects(otros.guardar(null, { ...base, empleado_id: 999999 }), /foreign key/);
    const uno = await otros.guardar(null, base);
    const conceptos = require('../src/conceptos');
    // Simula la actualización de una instalación que ya tenía cargas diarias.
    await pool.query("DELETE FROM config WHERE clave='catalogo_otros_inicializado'");
    await migrate();
    const importado = (await conceptos.listar()).find((c) => c.nombre === base.concepto);
    assert.ok(importado);
    await conceptos.guardar(importado.id, { nombre: 'Mano a mano especial' });
    assert.equal((await otros.listar()).find((m) => m.id === uno.id).concepto, base.concepto);
    await assert.rejects(conceptos.guardar(null, { nombre: 'MANO A MANO ESPECIAL' }), /duplicate key/);
    await assert.rejects(conceptos.guardar(null, { nombre: ' ' }), /nombre/);
    const nuevoConcepto = await conceptos.guardar(null, { nombre: '  Horas   extra  ' });
    assert.equal(nuevoConcepto.nombre, 'Horas extra');
    await conceptos.eliminar(importado.id);
    await migrate();
    assert.equal((await conceptos.listar()).some((c) => c.nombre.includes('Mano a mano')), false);
    assert.equal((await otros.listar()).find((m) => m.id === uno.id).concepto, base.concepto);
    const dos = await otros.guardar(null, { ...base, fecha: '2026-12-01', concepto: 'Premio', importe: 10000 });
    await otros.guardar(dos.id, { ...base, fecha: '2026-12-01', concepto: 'Premio', importe: 20000 });
    const borrado = await otros.guardar(null, base);
    await otros.eliminar(borrado.id);
    await otros.guardar(null, { ...base, fecha: '2026-11-30' });
    await otros.guardar(null, { ...base, fecha: '2026-12-05' });
    assert.equal((await otros.calcular('2026-12-04')).total, 100000, 'Incluye noviembre aunque la fecha de inicio sea diciembre');
    await assert.rejects(otros.calcular('2026-12-03'), /viernes/);
    await assert.rejects(otros.confirmar('2026-12-04', [`${e.id}|1`]), /pendientes/);
    const resultados = await Promise.allSettled([otros.confirmar('2026-12-04'), otros.confirmar('2026-12-04')]);
    assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1, 'No se paga dos veces en paralelo');
    const pago = resultados.find((r) => r.status === 'fulfilled').value;
    assert.equal(pago.recibos.length, 1);
    assert.equal(pago.recibos[0].importe, 100000);
    assert.match(pago.recibos[0].detalle, /Mano a mano/);
    assert.match(pago.recibos[0].detalle, /Premio/);
    assert.equal((await otros.calcular('2026-12-04')).total, 0);
    await assert.rejects(otros.guardar(uno.id, base), /liquidado/);
    await assert.rejects(otros.eliminar(uno.id), /liquidado/);
    await assert.rejects(recibos.anularRecibo(pago.recibos[0].id), /liquidación semanal/);
    await liq.anular(pago.liquidacion.id);
    assert.equal((await otros.calcular('2026-12-04')).total, 100000);
    const anterior = await recibos.listar({ liquidacion_id: pago.liquidacion.id });
    assert.equal(anterior[0].anulado, true);
    await assert.rejects(liq.anular(pago.liquidacion.id), /ya estaba anulada/);
    const nuevo = await otros.confirmar('2026-12-04');
    assert.ok(nuevo.recibos[0].numero > pago.recibos[0].numero);
    assert.equal((await otros.calcular('2026-12-11')).total, 40000, 'Pendientes hasta el siguiente viernes');
    assert.equal((await otros.listar()).filter((m) => m.liquidacion_id).length, 3);
    const { app } = require('../src/server');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const root = `http://127.0.0.1:${server.address().port}`;
    try {
      const home = await (await fetch(root)).text();
      assert.match(home, /src="otros.js"/);
      const listado = await fetch(root + '/api/otros');
      assert.equal(listado.status, 200);
      assert.ok((await listado.json()).length > 0);
      const invalid = await fetch(root + '/api/otros/0', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(base) });
      assert.equal(invalid.status, 400);
      const impresion = await fetch(root + '/imprimir/recibos?liquidacion_id=' + nuevo.liquidacion.id);
      assert.equal(impresion.status, 200);
      assert.match(await impresion.text(), /Mano a mano/);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  } finally { await pool.end(); }
});
