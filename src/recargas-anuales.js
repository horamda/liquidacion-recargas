const { pool } = require('./db');

async function informeAnual(anio, validas = 'AMBOS', sucursalId = null, client = pool) {
  if (!Number.isInteger(anio) || anio < 2026 || anio > 9998) throw new Error('Año inválido');
  validas = String(validas).trim().toUpperCase();
  if (!['AMBOS', 'R', 'S'].includes(validas)) throw new Error('Filtro VALIDAS inválido');
  const sucursal = sucursalId == null || sucursalId === '' ? null : Number(sucursalId);
  if (sucursal !== null && (!Number.isSafeInteger(sucursal) || sucursal <= 0)) throw new Error('Sucursal inválida');
  const { rows } = await client.query(
    `SELECT e.id AS empleado_id, e.legajo, e.nombre, UPPER(TRIM(e.puesto)) AS puesto, c.mes, c.anio, c.cantidad
     FROM empleados e
     LEFT JOIN (
       SELECT p.empleado_id, EXTRACT(YEAR FROM r.fecha)::int AS anio, EXTRACT(MONTH FROM r.fecha)::int AS mes, COUNT(*)::int AS cantidad
       FROM recarga_personas p JOIN recargas r ON r.id = p.recarga_id
       WHERE r.fecha >= $1 AND r.fecha < $2 AND NOT r.eliminada_en_planilla
         AND ($3 = 'AMBOS' OR r.validas = $3)
         AND ($4::int IS NULL OR r.sucursal_id = $4)
       GROUP BY p.empleado_id, EXTRACT(YEAR FROM r.fecha), EXTRACT(MONTH FROM r.fecha)
     ) c ON c.empleado_id = e.id
     WHERE UPPER(TRIM(e.puesto)) IN ('CHOFER', 'AYUDANTE')
     ORDER BY CASE UPPER(TRIM(e.puesto)) WHEN 'CHOFER' THEN 0 ELSE 1 END,
              e.legajo NULLS LAST, e.nombre, e.id, c.mes`,
    ['2026-12-01', `${anio + 1}-01-01`, validas, sucursal],
  );
  const empleados = new Map();
  const periodos = Array.from({ length: (anio - 2026) * 12 + 1 }, (_, i) => {
    const indice = 11 + i;
    return { anio: 2026 + Math.floor(indice / 12), mes: indice % 12 + 1 };
  });
  const meses = Array(periodos.length).fill(0);
  for (const r of rows) {
    if (!empleados.has(r.empleado_id)) empleados.set(r.empleado_id, {
      empleado_id: r.empleado_id, legajo: r.legajo, nombre: r.nombre, puesto: r.puesto, meses: Array(periodos.length).fill(0), total: 0,
    });
    if (r.mes == null) continue;
    const f = empleados.get(r.empleado_id);
    const cantidad = Number(r.cantidad);
    const indice = (Number(r.anio) - 2026) * 12 + Number(r.mes) - 12;
    f.meses[indice] += cantidad;
    f.total += cantidad;
    meses[indice] += cantidad;
  }
  return { anio, validas, sucursal_id: sucursal, periodos, filas: [...empleados.values()], totales: { meses, total: meses.reduce((s, n) => s + n, 0) } };
}

module.exports = { informeAnual };
