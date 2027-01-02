const test = require('node:test');
const assert = require('node:assert/strict');
const { calcular } = require('../src/liquidacion');

test('un vendedor cobra según el rol de cada recarga y su condición', async () => {
  const client = { query: async (sql) => {
    if (sql.includes('FROM config')) return { rows: [{ clave: 'fecha_inicio', valor: '2026-12-01' }] };
    if (sql.includes('FROM tarifas')) return { rows: [
      { anio: 2027, mes: 1, rol: 'CHOFER', condicion: 'FIJO', importe: 100 },
      { anio: 2027, mes: 1, rol: 'AYUDANTE', condicion: 'FIJO', importe: 60 },
    ] };
    return { rows: ['CHOFER', 'AYUDANTE'].map((rol, i) => ({
      id: i + 1, rol, empleado_id: 1, empleado: 'PERSONA DE VENTAS', puesto: 'VENDEDOR',
      condicion: 'FIJO', sector: 'VENTAS', activo: true, fecha: '2027-01-02', fila: i + 2, sucursal_id: 1,
    })) };
  } };
  const r = await calcular('2027-01-08', client);
  assert.equal(r.total, 160);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].cant_chofer, 1);
  assert.equal(r.items[0].cant_ayudante, 1);
});

test('API permite crear y editar personal de Ventas y otros sectores conservando su puesto', async (t) => {
  const { pool } = require('../src/db');
  const planilla = require('../src/planilla');
  t.mock.method(planilla, 'revincular', async () => {});
  t.mock.method(pool, 'query', async (sql, args) => {
    if (sql.startsWith('INSERT INTO empleados')) return { rows: [{ id: 1, nombre: args[1], puesto: args[2], sector: args[6] }] };
    if (sql.startsWith('UPDATE empleados')) return { rows: [{ id: args[0], nombre: args[2], puesto: args[3], sector: args[7] }] };
    throw new Error('Consulta inesperada');
  });
  const { app } = require('../src/server');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    for (const sector of ['VENTAS', 'OTROS']) for (const method of ['POST', 'PUT']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/empleados${method === 'PUT' ? '/1' : ''}`, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: 'PERSONA DE PRUEBA', puesto: 'VENDEDOR', condicion: 'FIJO', sector }),
      });
      assert.equal(response.status, 200);
      const empleado = await response.json();
      assert.equal(empleado.sector, sector);
      assert.equal(empleado.puesto, 'VENDEDOR');
    }
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
