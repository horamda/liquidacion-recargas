const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { leerEmpleadosExcel } = require('../src/empleados-excel');
const { validarEmpleados } = require('../src/importar-empleados');

async function archivo(rows) {
  const w = new ExcelJS.Workbook();
  const s = w.addWorksheet('Empleados');
  s.addRow(['Exportación de empleados']);
  s.addRow(['legajo', 'apellido', 'nombre', 'tipo_contrato', 'estado', 'sector_nombre', 'puesto_nombre']);
  s.addRow(['Legajo  *', 'Apellido *', 'Nombre *', 'Tipo contrato', 'Estado', 'Sector nombre', 'Puesto nombre']);
  rows.forEach((r) => s.addRow(r));
  w.addWorksheet('Sectores').addRow(['Información auxiliar']);
  return w.xlsx.writeBuffer();
}

test('lee Fichaya, omite etiquetas y auxiliares, filtra sectores y convierte contratos y estados', async () => {
  const r = await leerEmpleadosExcel(await archivo([
    [1, 'Pérez', 'Ana', 'efectivo', 'activo', 'OPERACIONES', 'CHOFER'],
    [2, 'Gómez', 'Luis', 'temporal', 'eventual', 'ALMACÉN', 'OPERARIO'],
    [3, 'Díaz', 'Eva', 'otro', 'suspendido', 'ALMACEN', 'SUPERVISOR'],
    [4, 'Otro', 'Sector', 'efectivo', 'activo', 'VENTAS', 'VENDEDOR'],
  ]));
  validarEmpleados(r.empleados);
  assert.equal(r.excluidos, 1);
  assert.equal(r.empleados.length, 3);
  assert.deepEqual(r.empleados[0], { legajo: 1, nombre: 'PÉREZ, ANA', puesto: 'CHOFER', condicion: 'FIJO', activo: true, sector: 'OPERACIONES' });
  assert.equal(r.empleados[1].condicion, 'TEMPORARIO');
  assert.equal(r.empleados[1].activo, true);
  assert.equal(r.empleados[2].condicion, null);
  assert.equal(r.empleados[2].activo, false);
});

test('rechaza archivos dañados, columnas faltantes, estados desconocidos y legajos duplicados', async () => {
  await assert.rejects(leerEmpleadosExcel(Buffer.from('invalid')), /xlsx válido/);
  const w = new ExcelJS.Workbook(); w.addWorksheet('Empleados').addRow(['legajo']);
  await assert.rejects(leerEmpleadosExcel(await w.xlsx.writeBuffer()), /columnas/);
  await assert.rejects(leerEmpleadosExcel(await archivo([[1, 'A', 'B', 'efectivo', 'desconocido', 'ALMACEN', 'OPERARIO']])), /estado desconocido/);
  const row = [1, 'A', 'B', 'efectivo', 'activo', 'ALMACEN', 'OPERARIO'];
  const r = await leerEmpleadosExcel(await archivo([row, row]));
  assert.throws(() => validarEmpleados(r.empleados), /duplicado/);
  assert.throws(() => validarEmpleados([null]), /Empleado inválido/);
});

test('conserva compatibilidad con el JSON preparado', () => {
  const empleados = require('../src/data/empleados-20261205.json');
  assert.doesNotThrow(() => validarEmpleados(empleados));
});

test('identifica al empleado y la fila cuando falta el legajo o es inválido', async () => {
  for (const legajo of ['', 0, -1, 'ABC', 1.5]) {
    await assert.rejects(
      leerEmpleadosExcel(await archivo([[legajo, 'APELLIDO DE PRUEBA', 'NOMBRE', 'temporal', 'activo', 'OPERACIONES', 'CHOFER']])),
      (e) => /Fila 4: APELLIDO DE PRUEBA, NOMBRE/.test(e.message) && /legajo/.test(e.message) && /No se importó ningún empleado/.test(e.message),
    );
  }
});
