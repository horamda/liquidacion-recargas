const { pool, tx } = require('./db');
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
  const { rows } = await pool.query(`SELECT n.*, COALESCE((SELECT json_agg(json_build_object(
    'id',a.id,'nombre',a.nombre,'tipo',a.tipo,'tamano',octet_length(a.contenido)) ORDER BY a.id)
    FROM anotacion_adjuntos a WHERE a.anotacion_id=n.id), '[]'::json) AS adjuntos
    FROM anotaciones n ORDER BY fecha DESC, id DESC`);
  return rows;
}

function validarAdjunto(a) {
  if (!a || typeof a.nombre !== 'string' || !a.nombre.trim() || a.nombre.length > 255) throw new Error('Nombre de archivo inválido');
  if (typeof a.base64 !== 'string' || a.base64.length > 6990508 || a.base64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(a.base64)) throw new Error('Archivo inválido o mayor a 5 MB');
  const contenido = Buffer.from(a.base64, 'base64');
  if (contenido.toString('base64') !== a.base64) throw new Error('Archivo inválido');
  if (!contenido.length || contenido.length > 5242880) throw new Error('Cada archivo debe tener entre 1 byte y 5 MB');
  let tipo = 'application/octet-stream';
  if (contenido.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) tipo = 'image/png';
  else if (contenido[0] === 255 && contenido[1] === 216 && contenido[2] === 255) tipo = 'image/jpeg';
  else if (['GIF87a','GIF89a'].includes(contenido.toString('ascii',0,6))) tipo = 'image/gif';
  else if (contenido.toString('ascii',0,4) === 'RIFF' && contenido.toString('ascii',8,12) === 'WEBP') tipo = 'image/webp';
  return { nombre: a.nombre.trim(), tipo, contenido };
}

async function guardar(id, b) {
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new Error('Anotación inválida');
  const args = validar(b);
  if (b.adjuntos !== undefined && !Array.isArray(b.adjuntos)) throw new Error('Adjuntos inválidos');
  if (b.eliminar_adjuntos !== undefined && !Array.isArray(b.eliminar_adjuntos)) throw new Error('Adjuntos a eliminar inválidos');
  if ((b.adjuntos || []).length > 5) throw new Error('Máximo 5 archivos por anotación');
  const nuevos = (b.adjuntos || []).map(validarAdjunto);
  const quitar = [...new Set(b.eliminar_adjuntos || [])];
  if (quitar.some((x) => !Number.isInteger(x) || x <= 0)) throw new Error('Adjunto inválido');
  return tx(async (client) => {
  const { rows: [nota] } = await client.query(id === null
    ? 'INSERT INTO anotaciones(fecha,titulo,categoria,observaciones) VALUES ($1,$2,$3,$4) RETURNING *'
    : 'UPDATE anotaciones SET fecha=$1,titulo=$2,categoria=$3,observaciones=$4,actualizado=now() WHERE id=$5 RETURNING *', id === null ? args : [...args, id]);
  if (!nota) throw Object.assign(new Error('La anotación ya no existe'), { status: 404 });
  if (quitar.length) {
    const { rowCount } = await client.query('DELETE FROM anotacion_adjuntos WHERE anotacion_id=$1 AND id=ANY($2::int[])', [nota.id, quitar]);
    if (rowCount !== quitar.length) throw new Error('Un adjunto ya no existe o no pertenece a esta anotación');
  }
  const { rows: [cantidad] } = await client.query('SELECT count(*)::int AS n FROM anotacion_adjuntos WHERE anotacion_id=$1', [nota.id]);
  if (cantidad.n + nuevos.length > 5) throw new Error('Máximo 5 archivos por anotación');
  for (const a of nuevos) await client.query('INSERT INTO anotacion_adjuntos(anotacion_id,nombre,tipo,contenido) VALUES ($1,$2,$3,$4)', [nota.id,a.nombre,a.tipo,a.contenido]);
  return nota;
  });
}

async function obtenerAdjunto(id) {
  const { rows: [a] } = await pool.query('SELECT * FROM anotacion_adjuntos WHERE id=$1', [id]);
  if (!a) throw Object.assign(new Error('El archivo ya no existe'), { status: 404 });
  return a;
}

async function eliminar(id) {
  const { rowCount } = await pool.query('DELETE FROM anotaciones WHERE id=$1', [id]);
  if (!rowCount) throw Object.assign(new Error('La anotación ya no existe'), { status: 404 });
  return { ok: true };
}

module.exports = { listar, guardar, eliminar, obtenerAdjunto };
