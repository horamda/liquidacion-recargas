const { pool, tx } = require('./db');
const { reservarNumeros } = require('./config');
const { sumarDias, fechaLarga } = require('./util');

function validar(b) {
  const fecha = String(b.fecha || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(Date.parse(fecha)) || new Date(fecha).toISOString().slice(0, 10) !== fecha) throw new Error('Fecha inválida');
  const importe = Math.round(Number(b.importe) * 100) / 100;
  if (!Number.isFinite(importe) || importe <= 0 || importe >= 1e12) throw new Error('Importe inválido');
  const empleado = b.empleado_id == null || b.empleado_id === '' ? null : Number(b.empleado_id);
  const sucursal = Number(b.sucursal_id);
  if ((empleado !== null && (!Number.isInteger(empleado) || empleado <= 0)) || !Number.isInteger(sucursal) || sucursal <= 0) throw new Error('Empleado o sucursal inválidos');
  const concepto = String(b.concepto || '').trim();
  if (!concepto || concepto.length > 200) throw new Error('Ingresá un concepto de hasta 200 caracteres');
  return [fecha, empleado, sucursal, concepto, importe, String(b.detalle || '').trim()];
}

async function guardar(id, body) {
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new Error('Movimiento inválido');
  const valores = validar(body);
  const sql = id
    ? `UPDATE otros_movimientos SET fecha=$1, empleado_id=$2, sucursal_id=$3, concepto=$4, importe=$5, detalle=$6 WHERE id=$7 AND liquidacion_id IS NULL RETURNING *`
    : `INSERT INTO otros_movimientos(fecha, empleado_id, sucursal_id, concepto, importe, detalle) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`;
  const { rows: [r] } = await pool.query(sql, id ? [...valores, id] : valores);
  if (!r) throw new Error('El movimiento no existe o ya fue liquidado');
  return r;
}

async function eliminar(id) {
  const { rowCount } = await pool.query('DELETE FROM otros_movimientos WHERE id=$1 AND liquidacion_id IS NULL', [id]);
  if (!rowCount) throw new Error('El movimiento no existe o ya fue liquidado');
  return { ok: true };
}

async function listar() {
  const { rows } = await pool.query(`SELECT m.*, COALESCE(e.nombre, 'Gasto general (sin empleado)') AS empleado, s.nombre AS sucursal, r.numero AS recibo_numero
    FROM otros_movimientos m LEFT JOIN empleados e ON e.id=m.empleado_id JOIN sucursales s ON s.id=m.sucursal_id
    LEFT JOIN recibos r ON r.id=m.recibo_id ORDER BY m.fecha DESC, m.id DESC`);
  return rows;
}

async function calcular(viernes, client = pool) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(viernes || '') || !Number.isFinite(Date.parse(viernes)) || new Date(viernes).toISOString().slice(0, 10) !== viernes) throw new Error('Fecha de pago inválida');
  const hasta = viernes;
  const desde = sumarDias(hasta, -6);
  const { rows } = await client.query(`SELECT m.*, COALESCE(e.nombre, 'Gasto general (sin empleado)') AS empleado, e.legajo FROM otros_movimientos m
    LEFT JOIN empleados e ON e.id=m.empleado_id WHERE m.liquidacion_id IS NULL AND m.fecha <= $1
    ORDER BY m.fecha, m.id`, [hasta]);
  const grupos = new Map();
  for (const m of rows) {
    const key = `${m.empleado_id}|${m.sucursal_id}`;
    if (!grupos.has(key)) grupos.set(key, { empleado_id: m.empleado_id, sucursal_id: m.sucursal_id, empleado: m.empleado, legajo: m.legajo, importe: 0, lineas: [] });
    const g = grupos.get(key);
    g.importe = Math.round((g.importe + Number(m.importe)) * 100) / 100;
    g.lineas.push(m);
  }
  const items = [...grupos.values()].sort((a, b) => a.empleado.localeCompare(b.empleado));
  return { viernes, desde, hasta, items, total: Math.round(items.reduce((s, i) => s + i.importe, 0) * 100) / 100 };
}

async function confirmar(viernes, excluir = []) {
  if (!Array.isArray(excluir)) throw new Error('Selección inválida');
  return tx(async (client) => {
    await client.query('LOCK TABLE liquidaciones IN EXCLUSIVE MODE');
    // Impide editar, borrar o agregar movimientos entre el cálculo y su pago.
    await client.query('LOCK TABLE otros_movimientos IN SHARE ROW EXCLUSIVE MODE');
    const prev = await calcular(viernes, client);
    const items = prev.items.filter((i) => !excluir.includes(`${i.empleado_id}|${i.sucursal_id}`));
    if (!items.length) throw new Error('No hay conceptos pendientes para liquidar');
    const total = Math.round(items.reduce((s, i) => s + i.importe, 0) * 100) / 100;
    const { rows: [liquidacion] } = await client.query(`INSERT INTO liquidaciones(fecha_pago, desde, hasta, total, tipo) VALUES ($1,$2,$3,$4,'OTROS') RETURNING *`, [viernes, prev.desde, prev.hasta, total]);
    const numeros = await reservarNumeros(client, items.length);
    const recibos = [];
    for (const [n, it] of items.entries()) {
      const detalle = it.lineas.map((m) => `${fechaLarga(m.fecha)}: ${m.concepto} $${Number(m.importe).toFixed(2)}${m.detalle ? ' — ' + m.detalle : ''}`).join('\n');
      const { rows: [r] } = await client.query(`INSERT INTO recibos(numero, fecha, empleado_id, sucursal_id, importe, concepto, detalle, tipo, liquidacion_id, lote)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'OTRO',$8,$9) RETURNING *`, [numeros[n], viernes, it.empleado_id, it.sucursal_id, it.importe, `Otros conceptos - pendientes hasta el ${fechaLarga(prev.hasta)}`, detalle, liquidacion.id, `LIQ-${liquidacion.id}`]);
      await client.query('UPDATE otros_movimientos SET liquidacion_id=$1, recibo_id=$2 WHERE id=ANY($3::int[])', [liquidacion.id, r.id, it.lineas.map((m) => m.id)]);
      recibos.push(r);
    }
    return { liquidacion, recibos };
  });
}

module.exports = { validar, guardar, eliminar, listar, calcular, confirmar };
