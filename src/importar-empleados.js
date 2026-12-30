const { tx } = require('./db');
const { normalizarNombre } = require('./util');

const COINCIDENCIAS = new Map([
  [160, 'MARTIN, OSCAR'], [115, 'DE LEON, CRISTIAN'], [126, 'ROMERO, HECTOR'],
  [2154, 'FERNANDEZ, ROBERTO'], [2183, 'JIMENEZ, FACUNDO'],
]);
const CLAVE = 'importacion_empleados_20261205_operaciones_almacen';

function validarEmpleados(empleados) {
  if (!Array.isArray(empleados) || !empleados.length || empleados.length > 1000) throw new Error('Archivo de empleados inválido');
  const legajos = new Set();
  for (const e of empleados) {
    if (!e || typeof e !== 'object') throw new Error('Empleado inválido');
    if (!Number.isInteger(e.legajo) || e.legajo <= 0 || legajos.has(e.legajo)) throw new Error('Legajo inválido o duplicado en el archivo');
    legajos.add(e.legajo);
    if (typeof e.nombre !== 'string' || !e.nombre.trim() || e.nombre.length > 200 || typeof e.puesto !== 'string' || !e.puesto.trim() || e.puesto.length > 100) throw new Error('Nombre o puesto inválido');
    if (![null, 'FIJO', 'TEMPORARIO'].includes(e.condicion) || typeof e.activo !== 'boolean') throw new Error('Condición o estado inválido');
    if (!['OPERACIONES', 'ALMACEN'].includes(e.sector)) throw new Error('Sector fuera del alcance de la importación');
  }
}

async function importarEmpleados(empleados, { unaVez = true } = {}) {
  validarEmpleados(empleados);
  return tx(async (client) => {
    await client.query('LOCK TABLE empleados IN SHARE ROW EXCLUSIVE MODE');
    const { rowCount } = await client.query('SELECT 1 FROM config WHERE clave=$1', [CLAVE]);
    if (unaVez && rowCount) return { omitida: true };
    const { rows: existentes } = await client.query('SELECT * FROM empleados');
    const resumen = { agregados: 0, legajos_completados: 0, existentes: 0, conflictos: [] };
    for (const e of empleados) {
      if (!['OPERACIONES', 'ALMACEN'].includes(e.sector)) throw new Error('Sector fuera del alcance de la importación');
      if (existentes.some((x) => x.legajo === e.legajo)) { resumen.existentes++; continue; }
      const nombres = [normalizarNombre(e.nombre), normalizarNombre(COINCIDENCIAS.get(e.legajo))].filter(Boolean);
      const coincidencias = existentes.filter((x) => nombres.includes(normalizarNombre(x.nombre)));
      if (coincidencias.length) {
        if (coincidencias.length !== 1 || coincidencias[0].legajo !== null) {
          resumen.conflictos.push(e.legajo); continue;
        }
        await client.query('UPDATE empleados SET legajo=$1 WHERE id=$2 AND legajo IS NULL', [e.legajo, coincidencias[0].id]);
        coincidencias[0].legajo = e.legajo;
        resumen.legajos_completados++;
      } else {
        const { rows: [nuevo] } = await client.query(`INSERT INTO empleados(legajo,nombre,puesto,condicion,activo,sector)
          VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [e.legajo, e.nombre, e.puesto, e.condicion, e.activo, e.sector]);
        existentes.push(nuevo); resumen.agregados++;
      }
    }
    // Se ejecuta una sola vez: futuros reinicios respetan las ediciones del usuario.
    if (unaVez) await client.query('INSERT INTO config(clave,valor) VALUES ($1,$2)', [CLAVE, JSON.stringify(resumen)]);
    return resumen;
  });
}

module.exports = { importarEmpleados, validarEmpleados };
