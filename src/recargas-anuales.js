const { pool } = require('./db');

async function informeAnual(anio, validas = 'AMBOS', client = pool) {
  if (!Number.isInteger(anio) || anio < 1900 || anio > 9998) throw new Error('Año inválido');
  validas = String(validas).trim().toUpperCase();
  if (!['AMBOS', 'R', 'S'].includes(validas)) throw new Error('Filtro VALIDAS inválido');
  const { rows } = await client.query(
    `SELECT e.id AS empleado_id, e.legajo, e.nombre, c.mes, c.cantidad
     FROM empleados e
     LEFT JOIN (
       SELECT p.empleado_id, EXTRACT(MONTH FROM r.fecha)::int AS mes, COUNT(*)::int AS cantidad
       FROM recarga_personas p JOIN recargas r ON r.id = p.recarga_id
       WHERE r.fecha >= $1 AND r.fecha < $2 AND NOT r.eliminada_en_planilla
         AND ($3 = 'AMBOS' OR r.validas = $3)
       GROUP BY p.empleado_id, EXTRACT(MONTH FROM r.fecha)
     ) c ON c.empleado_id = e.id
     ORDER BY e.legajo NULLS LAST, e.nombre, e.id, c.mes`,
    [`${anio}-01-01`, `${anio + 1}-01-01`, validas],
  );
  const empleados = new Map();
  const meses = Array(12).fill(0);
  for (const r of rows) {
    if (!empleados.has(r.empleado_id)) empleados.set(r.empleado_id, {
      empleado_id: r.empleado_id, legajo: r.legajo, nombre: r.nombre, meses: Array(12).fill(0), total: 0,
    });
    if (r.mes == null) continue;
    const f = empleados.get(r.empleado_id);
    const cantidad = Number(r.cantidad);
    f.meses[r.mes - 1] += cantidad;
    f.total += cantidad;
    meses[r.mes - 1] += cantidad;
  }
  return { anio, validas, filas: [...empleados.values()], totales: { meses, total: meses.reduce((s, n) => s + n, 0) } };
}

module.exports = { informeAnual };
