const { pool } = require('./db');
const CATEGORIAS = ['GENERAL', 'EMPLEADOS', 'SINDICATO', 'TARIFAS'];

function validar(b) {
  const fecha = String(b.fecha || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(Date.parse(fecha)) || new Date(fecha).toISOString().slice(0, 10) !== fecha) throw new Error('Fecha inválida');
  const titulo = String(b.titulo || '').trim();
  const observaciones = String(b.observaciones || '').trim();
  if (!titulo || titulo.length > 200) throw new Error('Ingresá un título de hasta 200 caracteres');
  if (!observaciones || observaciones.length > 20000) throw new Error('Ingresá observaciones de hasta 20000 caracteres');
  if (!CATEGORIAS.includes(b.categoria)) throw new Error('Categoría inválida');
  return [fecha, titulo, b.categoria, observaciones];
}

async function listar() {
  const { rows } = await pool.query('SELECT * FROM anotaciones ORDER BY fecha DESC, id DESC');
  return rows;
}

async function guardar(id, b) {
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new Error('Anotación inválida');
  const args = validar(b);
  const { rows: [nota] } = await pool.query(id === null
    ? 'INSERT INTO anotaciones(fecha,titulo,categoria,observaciones) VALUES ($1,$2,$3,$4) RETURNING *'
    : 'UPDATE anotaciones SET fecha=$1,titulo=$2,categoria=$3,observaciones=$4,actualizado=now() WHERE id=$5 RETURNING *', id === null ? args : [...args, id]);
  if (!nota) throw Object.assign(new Error('La anotación ya no existe'), { status: 404 });
  return nota;
}

async function eliminar(id) {
  const { rowCount } = await pool.query('DELETE FROM anotaciones WHERE id=$1', [id]);
  if (!rowCount) throw Object.assign(new Error('La anotación ya no existe'), { status: 404 });
  return { ok: true };
}

module.exports = { listar, guardar, eliminar };
