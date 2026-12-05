const test = require('node:test');
const assert = require('node:assert/strict');

test('recargas: fecha alternativa, corte inclusivo y recibos sin duplicar', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.match(url.pathname, /test/);
  process.env.DATABASE_URL = url.toString();
  const { pool } = require('../src/db');
  const { migrate } = require('../src/migrate');
  const liq = require('../src/liquidacion');
  try {
    await migrate();
    const { rows: [e] } = await pool.query('SELECT id FROM empleados WHERE legajo=58');
    for (const [n, [fecha, pagado]] of [['2026-11-30', false], ['2026-12-04', false], ['2026-12-05', false], ['2026-12-06', false], ['2026-12-05', true]].entries()) {
      const { rows: [r] } = await pool.query('INSERT INTO recargas(clave,fecha,sucursal_id,fila) VALUES ($1,$2,1,$3) RETURNING id', ['test-fecha-' + n, fecha, n + 1]);
      await pool.query(`INSERT INTO recarga_personas(recarga_id,posicion,rol,nombre_planilla,empleado_id,pagado_externo)
        VALUES ($1,0,'CHOFER','PEREYRA GABRIEL',$2,$3)`, [r.id, e.id, pagado]);
    }
    assert.equal((await liq.calcular('2026-12-04')).total, 110000);
    const sabado = await liq.calcular('2026-12-05');
    assert.equal(sabado.total, 220000);
    assert.deepEqual(sabado.items[0].lineas.map((l) => l.fecha), ['2026-12-04', '2026-12-05']);
    await assert.rejects(liq.calcular('2026-02-30'), /Fecha/);
    const { app } = require('../src/server');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/liquidaciones`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ viernes: '2026-12-05', excluir: [] }),
      });
      assert.equal(response.status, 200);
      const pago = await response.json();
      assert.equal(pago.liquidacion.fecha_pago, '2026-12-05');
      assert.equal(pago.recibos[0].fecha, '2026-12-05');
      assert.equal(pago.recibos[0].importe, 220000);
      assert.equal((await liq.calcular('2026-12-05')).total, 0);
      await assert.rejects(liq.confirmar('2026-12-05'), /nada para liquidar/);
      assert.equal((await liq.calcular('2026-12-06')).total, 110000);
      await liq.anular(pago.liquidacion.id);
      assert.equal((await liq.calcular('2026-12-05')).total, 220000);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  } finally { await pool.end(); }
});
