const { pool } = require('./db');

async function listar() {
  const { rows } = await pool.query('SELECT id, nombre FROM otros_conceptos ORDER BY lower(nombre)');
  return rows;
}

async function guardar(id, body) {
  const nombre = String(body.nombre || '').trim().replace(/\s+/g, ' ');
  if (!nombre || nombre.length > 200) throw new Error('Ingresá un nombre de hasta 200 caracteres');
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new Error('Concepto inválido');
  const { rows: [r] } = await pool.query(id === null
    ? 'INSERT INTO otros_conceptos(nombre) VALUES ($1) RETURNING *'
    : 'UPDATE otros_conceptos SET nombre=$1 WHERE id=$2 RETURNING *', id === null ? [nombre] : [nombre, id]);
  if (!r) throw new Error('El concepto ya no existe');
  return r;
}

async function eliminar(id) {
  const { rowCount } = await pool.query('DELETE FROM otros_conceptos WHERE id=$1', [id]);
  if (!rowCount) throw new Error('El concepto ya no existe');
  return { ok: true };
}

// Los movimientos conservan el nombre utilizado al cargarlos.
module.exports = { listar, guardar, eliminar };
