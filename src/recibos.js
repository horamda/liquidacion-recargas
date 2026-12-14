const crypto = require('crypto');
const { pool, tx } = require('./db');
const { reservarNumeros } = require('./config');

// Recibos por otros conceptos: uno o muchos a la vez.
// items: [{ empleado_id, importe, detalle? }]
async function crearOtros({ fecha, sucursal_id, concepto, detalle, items }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) throw new Error('Fecha inválida');
  if (!concepto || !String(concepto).trim()) throw new Error('Falta el concepto');
  if (!Array.isArray(items) || !items.length) throw new Error('Elegí al menos un empleado');
  const limpios = items.map((i) => ({
    empleado_id: Number(i.empleado_id),
    importe: Math.round(Number(i.importe) * 100) / 100,
    detalle: i.detalle != null && String(i.detalle).trim() ? String(i.detalle).trim() : (detalle || null),
  }));
  for (const i of limpios) {
    if (!i.empleado_id) throw new Error('Empleado inválido');
    if (!(i.importe > 0)) throw new Error('Todos los importes tienen que ser mayores a cero');
  }
  const lote = limpios.length > 1 ? `OTR-${crypto.randomBytes(4).toString('hex')}` : null;
  return tx(async (client) => {
    const { rows: [s] } = await client.query('SELECT id FROM sucursales WHERE id=$1', [sucursal_id]);
    if (!s) throw new Error('Sucursal inválida');
    const numeros = await reservarNumeros(client, limpios.length);
    const out = [];
    for (let k = 0; k < limpios.length; k++) {
      const i = limpios[k];
      const { rows: [r] } = await client.query(
        `INSERT INTO recibos(numero, fecha, empleado_id, sucursal_id, importe, concepto, detalle, tipo, lote)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'OTRO',$8) RETURNING *`,
        [numeros[k], fecha, i.empleado_id, sucursal_id, i.importe, String(concepto).trim(), i.detalle, lote],
      );
      out.push(r);
    }
    return { lote, recibos: out };
  });
}

async function anularRecibo(id) {
  const { rows: [r] } = await pool.query('SELECT * FROM recibos WHERE id=$1', [id]);
  if (!r) throw new Error('Recibo inexistente');
  if (r.liquidacion_id) throw new Error('Este recibo se anula desde su liquidación semanal');
  if (r.tipo === 'RECARGAS') throw new Error('Los recibos de recargas se anulan anulando la liquidación completa');
  await pool.query('UPDATE recibos SET anulado=TRUE WHERE id=$1', [id]);
  return { ok: true };
}

async function listar({ desde, hasta, tipo, empleado_id, liquidacion_id, lote, ids } = {}) {
  const cond = [];
  const args = [];
  const add = (sql, v) => { args.push(v); cond.push(sql.replace('?', '$' + args.length)); };
  if (ids && ids.length) add('r.id = ANY(?)', ids.map(Number));
  if (desde) add('r.fecha >= ?', desde);
  if (hasta) add('r.fecha <= ?', hasta);
  if (tipo) add('r.tipo = ?', tipo);
  if (empleado_id) add('r.empleado_id = ?', Number(empleado_id));
  if (liquidacion_id) add('r.liquidacion_id = ?', Number(liquidacion_id));
  if (lote) add('r.lote = ?', lote);
  const { rows } = await pool.query(
    `SELECT r.*, COALESCE(e.nombre, 'Gasto general (sin empleado)') AS empleado, e.legajo, s.nombre AS sucursal, s.emisor
     FROM recibos r LEFT JOIN empleados e ON e.id=r.empleado_id JOIN sucursales s ON s.id=r.sucursal_id
     ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
     ORDER BY r.numero DESC LIMIT 1000`, args,
  );
  return rows;
}

module.exports = { crearOtros, anularRecibo, listar };
