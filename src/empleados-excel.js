const ExcelJS = require('exceljs');

const normalizar = (v) => String(v ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

async function leerEmpleadosExcel(buffer) {
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(buffer); } catch { throw new Error('El archivo no es un Excel .xlsx válido'); }
  const sheet = workbook.worksheets.find((s) => normalizar(s.name) === 'EMPLEADOS');
  if (!sheet) throw new Error('Falta la hoja Empleados del Excel de Fichaya');
  const required = ['LEGAJO', 'APELLIDO', 'NOMBRE', 'TIPO_CONTRATO', 'ESTADO', 'SECTOR_NOMBRE', 'PUESTO_NOMBRE'];
  let header, cols;
  for (let i = 1; i <= Math.min(sheet.rowCount, 10); i++) {
    const map = {};
    sheet.getRow(i).eachCell((cell, col) => { map[normalizar(cell.text)] = col; });
    if (required.every((key) => map[key])) { header = i; cols = map; break; }
  }
  if (!header) throw new Error('Faltan columnas del listado de empleados de Fichaya');
  const empleados = [];
  let excluidos = 0;
  for (let i = header + 1; i <= sheet.rowCount; i++) {
    const row = sheet.getRow(i);
    const get = (key) => row.getCell(cols[key]).text.trim();
    // Fichaya incluye una segunda fila de etiquetas para lectura humana.
    if (/^LEGAJO\s*\*?$/.test(normalizar(get('LEGAJO')))) continue;
    if (required.every((key) => !get(key))) continue;
    const sector = normalizar(get('SECTOR_NOMBRE'));
    if (!['OPERACIONES', 'ALMACEN'].includes(sector)) { excluidos++; continue; }
    const legajo = Number(get('LEGAJO'));
    const nombre = `${get('APELLIDO')}, ${get('NOMBRE')}`.toUpperCase();
    if (!get('LEGAJO')) throw new Error(`Fila ${i}: ${nombre} no tiene legajo. Completalo en Fichaya y volvé a exportar el Excel. No se importó ningún empleado.`);
    if (!Number.isInteger(legajo) || legajo <= 0) throw new Error(`Fila ${i}: ${nombre} tiene un legajo inválido. Debe ser un número entero positivo. No se importó ningún empleado.`);
    const condicion = { EFECTIVO: 'FIJO', FIJO: 'FIJO', PERMANENTE: 'FIJO', TEMPORAL: 'TEMPORARIO', TEMPORARIO: 'TEMPORARIO', OTRO: null, '': null };
    const estados = { ACTIVO: true, EVENTUAL: true, INACTIVO: false, SUSPENDIDO: false };
    const contrato = normalizar(get('TIPO_CONTRATO'));
    const estado = normalizar(get('ESTADO'));
    if (!Object.hasOwn(condicion, contrato)) throw new Error(`Fila ${i}: tipo de contrato desconocido`);
    if (!Object.hasOwn(estados, estado)) throw new Error(`Fila ${i}: estado desconocido`);
    if (!get('APELLIDO') || !get('NOMBRE')) throw new Error(`Fila ${i}: falta apellido o nombre`);
    empleados.push({
      legajo,
      nombre,
      puesto: get('PUESTO_NOMBRE').toUpperCase(),
      condicion: condicion[contrato], activo: estados[estado], sector,
    });
  }
  return { empleados, excluidos };
}

module.exports = { leerEmpleadosExcel };
