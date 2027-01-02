require('./env');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { pool } = require('./db');
const { migrate } = require('./migrate');
const { getConfig, setConfig } = require('./config');
const planilla = require('./planilla');
const liq = require('./liquidacion');
const { informeAnual } = require('./recargas-anuales');
const recibos = require('./recibos');
const otros = require('./otros');
const conceptos = require('./conceptos');
const anotaciones = require('./anotaciones');
const { recibosHTML, informeHTML } = require('./impresion');
const { hoyAR, viernesActual, periodoSemana } = require('./util');

const app = express();

// ---------- Acceso con usuario y contraseña (APP_USER / APP_PASSWORD) ----------
const USER = process.env.APP_USER;
const PASS = process.env.APP_PASSWORD;
const igual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
app.get('/salud', (req, res) => res.json({ ok: true }));
app.use((req, res, next) => {
  if (!USER || !PASS) return next();
  const h = req.headers.authorization || '';
  const [tipo, val] = h.split(' ');
  if (tipo === 'Basic' && val) {
    const [u, ...p] = Buffer.from(val, 'base64').toString().split(':');
    if (igual(u, USER) && igual(p.join(':'), PASS)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Liquidacion recargas", charset="UTF-8"').status(401).send('Acceso restringido');
});

app.use('/api/anotaciones', express.json({ limit: '36mb' }));
app.use('/api/empleados/leer-excel', express.raw({ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', limit: '5mb' }));
app.use(express.json({ limit: '1mb' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Los archivos superan el tamaño permitido' });
  if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: 'Datos inválidos' });
  next(err);
});
app.use(express.static(path.join(__dirname, '..', 'public')));

const h = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  const status = e.status || (e.code && /^23/.test(e.code) ? 409 : 400);
  if (status >= 500 || !e.message) console.error(e);
  let msg = e.message || 'Error';
  if (e.code === '23505') msg = 'Ya existe un registro con esos datos (duplicado)';
  if (e.code === '23503') msg = 'No se puede: el registro está siendo usado';
  res.status(status).json({ error: msg });
});

// ---------- Configuración ----------
app.get('/api/config', h(async (req, res) => {
  const cfg = await getConfig();
  const { rows: sucursales } = await pool.query('SELECT * FROM sucursales ORDER BY id');
  res.json({ config: cfg, sucursales, hoy: hoyAR(), viernes: viernesActual(hoyAR()) });
}));
app.put('/api/config', h(async (req, res) => {
  const v = req.body || {};
  if (v.fecha_inicio && !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha_inicio)) throw new Error('Fecha de inicio inválida');
  if (v.proximo_recibo && !(Number(v.proximo_recibo) > 0)) throw new Error('Número de recibo inválido');
  await setConfig(v);
  res.json(await getConfig());
}));
app.put('/api/sucursales/:id', h(async (req, res) => {
  const { nombre, emisor } = req.body || {};
  if (!nombre || !emisor) throw new Error('Nombre y emisor son obligatorios');
  const { rows: [s] } = await pool.query(
    `INSERT INTO sucursales(id, nombre, emisor) VALUES ($1,$2,$3)
     ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, emisor=EXCLUDED.emisor RETURNING *`,
    [Number(req.params.id), nombre, emisor],
  );
  res.json(s);
}));

// ---------- Planilla ----------
app.post('/api/sincronizar', h(async (req, res) => res.json(await planilla.sincronizar())));

// ---------- Empleados ----------
const PUESTOS = ['CHOFER', 'AYUDANTE'];
const CONDICIONES = ['FIJO', 'TEMPORARIO'];
function validarEmpleado(b) {
  const e = {
    legajo: b.legajo === '' || b.legajo == null ? null : Number(b.legajo),
    nombre: String(b.nombre || '').trim().toUpperCase(),
    puesto: String(b.puesto || '').trim().toUpperCase(),
    extras_autorizado: b.extras_autorizado === undefined ? null : b.extras_autorizado,
    sector: b.sector === undefined ? null : String(b.sector || '').trim().toUpperCase(),
    condicion: b.condicion ? String(b.condicion).toUpperCase() : null,
    activo: b.activo !== false,
    alias: (Array.isArray(b.alias) ? b.alias : String(b.alias || '').split(/[,;\n]/))
      .map((a) => String(a).trim().toUpperCase()).filter(Boolean),
  };
  if (e.extras_autorizado !== null && typeof e.extras_autorizado !== 'boolean') throw new Error('La autorizacion de extras debe ser verdadera o falsa');
  if (e.sector !== null && !['','ALMACEN','OPERACIONES','LOGISTICA','VENTAS','OTROS'].includes(e.sector)) throw new Error('Sector invalido');
  if (!e.nombre) throw new Error('Falta el nombre');
  if (e.legajo !== null && !Number.isInteger(e.legajo)) throw new Error('Legajo inválido');
  if (!e.puesto || e.puesto.length > 100) throw new Error('Ingresá un puesto de hasta 100 caracteres');
  if (e.condicion && !CONDICIONES.includes(e.condicion)) throw new Error('Condición inválida');
  return e;
}
app.get('/api/empleados', h(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT e.*, (SELECT count(*)::int FROM recarga_personas p WHERE p.empleado_id=e.id) AS recargas
    FROM empleados e ORDER BY e.activo DESC, e.nombre`);
  res.json(rows);
}));
app.post('/api/empleados/leer-excel', h(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new Error('Seleccioná un archivo Excel .xlsx');
  const resultado = await require('./empleados-excel').leerEmpleadosExcel(req.body);
  require('./importar-empleados').validarEmpleados(resultado.empleados);
  res.json(resultado);
}));
app.post('/api/empleados/importar', h(async (req, res) => {
  const resultado = await require('./importar-empleados').importarEmpleados(req.body?.empleados, { unaVez: false });
  await planilla.revincular();
  res.json(resultado);
}));
app.post('/api/empleados', h(async (req, res) => {
  const e = validarEmpleado(req.body || {});
  const { rows: [r] } = await pool.query(
    "INSERT INTO empleados(legajo, nombre, puesto, condicion, activo, alias, sector, extras_autorizado) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,''),COALESCE($8,false)) RETURNING *",
    [e.legajo, e.nombre, e.puesto, e.condicion, e.activo, e.alias, e.sector, e.extras_autorizado],
  );
  await planilla.revincular();
  res.json(r);
}));
app.put('/api/empleados/:id', h(async (req, res) => {
  const e = validarEmpleado(req.body || {});
  const { rows: [r] } = await pool.query(
    'UPDATE empleados SET legajo=$2, nombre=$3, puesto=$4, condicion=$5, activo=$6, alias=$7, sector=COALESCE($8,sector), extras_autorizado=COALESCE($9,extras_autorizado) WHERE id=$1 RETURNING *',
    [Number(req.params.id), e.legajo, e.nombre, e.puesto, e.condicion, e.activo, e.alias, e.sector, e.extras_autorizado],
  );
  if (!r) throw Object.assign(new Error('Empleado inexistente'), { status: 404 });
  await planilla.revincular();
  res.json(r);
}));
app.delete('/api/empleados/:id', h(async (req, res) => {
  await pool.query('UPDATE recarga_personas SET empleado_id=NULL WHERE empleado_id=$1 AND liquidacion_id IS NULL', [Number(req.params.id)]);
  await pool.query('DELETE FROM empleados WHERE id=$1', [Number(req.params.id)]);
  res.json({ ok: true });
}));
// Agrega un nombre de la planilla como alias de un empleado
app.post('/api/empleados/:id/alias', h(async (req, res) => {
  const alias = String(req.body?.alias || '').trim().toUpperCase();
  if (!alias) throw new Error('Alias vacío');
  await pool.query('UPDATE empleados SET alias = array_append(alias, $2) WHERE id=$1 AND NOT ($2 = ANY(alias))', [Number(req.params.id), alias]);
  const cambios = await planilla.revincular();
  res.json({ ok: true, cambios });
}));
app.get('/api/sin-vincular', h(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT p.nombre_planilla AS nombre, count(*)::int AS cant, min(r.fecha) AS desde, max(r.fecha) AS hasta
    FROM recarga_personas p JOIN recargas r ON r.id=p.recarga_id
    WHERE p.empleado_id IS NULL AND p.liquidacion_id IS NULL AND NOT p.pagado_externo AND NOT r.eliminada_en_planilla
    GROUP BY p.nombre_planilla ORDER BY cant DESC`);
  res.json(rows);
}));

// ---------- Tarifas ----------
function validarTarifa(b) {
  const t = {
    anio: Number(b.anio), mes: Number(b.mes),
    rol: String(b.rol || '').toUpperCase(), condicion: String(b.condicion || '').toUpperCase(),
    importe: Math.round(Number(b.importe) * 100) / 100,
  };
  if (!(t.anio >= 2000 && t.anio <= 2100)) throw new Error('Año inválido');
  if (!(t.mes >= 1 && t.mes <= 12)) throw new Error('Mes inválido');
  if (!PUESTOS.includes(t.rol)) throw new Error('Tipo inválido');
  if (!CONDICIONES.includes(t.condicion)) throw new Error('Estado inválido');
  if (!(t.importe >= 0)) throw new Error('Importe inválido');
  return t;
}
app.get('/api/tarifas', h(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM tarifas ORDER BY anio DESC, mes DESC, rol, condicion');
  res.json(rows);
}));
app.post('/api/tarifas', h(async (req, res) => {
  const t = validarTarifa(req.body || {});
  const { rows: [r] } = await pool.query(
    'INSERT INTO tarifas(anio, mes, rol, condicion, importe) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [t.anio, t.mes, t.rol, t.condicion, t.importe],
  );
  res.json(r);
}));
app.put('/api/tarifas/:id', h(async (req, res) => {
  const t = validarTarifa(req.body || {});
  const { rows: [r] } = await pool.query(
    'UPDATE tarifas SET anio=$2, mes=$3, rol=$4, condicion=$5, importe=$6 WHERE id=$1 RETURNING *',
    [Number(req.params.id), t.anio, t.mes, t.rol, t.condicion, t.importe],
  );
  if (!r) throw Object.assign(new Error('Tarifa inexistente'), { status: 404 });
  res.json(r);
}));
app.delete('/api/tarifas/:id', h(async (req, res) => {
  await pool.query('DELETE FROM tarifas WHERE id=$1', [Number(req.params.id)]);
  res.json({ ok: true });
}));
// Copia las 4 tarifas de un mes a otro
app.post('/api/tarifas/copiar', h(async (req, res) => {
  const { de_anio, de_mes, a_anio, a_mes } = req.body || {};
  const { rowCount } = await pool.query(
    `INSERT INTO tarifas(anio, mes, rol, condicion, importe)
     SELECT $3, $4, rol, condicion, importe FROM tarifas WHERE anio=$1 AND mes=$2
     ON CONFLICT (anio, mes, rol, condicion) DO NOTHING`,
    [Number(de_anio), Number(de_mes), Number(a_anio), Number(a_mes)],
  );
  res.json({ copiadas: rowCount });
}));

// ---------- Recargas ----------
app.get('/api/recargas', h(async (req, res) => {
  const desde = req.query.desde || (await getConfig()).fecha_inicio;
  const hasta = req.query.hasta || '2100-01-01';
  const { rows } = await pool.query(`
    SELECT r.id, r.fila, r.fecha, r.camion, r.sucursal_id, r.estado_planilla, r.observaciones, r.eliminada_en_planilla,
      json_agg(json_build_object('posicion', p.posicion, 'rol', p.rol, 'nombre', p.nombre_planilla,
        'empleado', e.nombre, 'condicion', e.condicion, 'pagado_externo', p.pagado_externo,
        'liquidacion_id', p.liquidacion_id, 'recibo_numero', rc.numero, 'importe', p.importe) ORDER BY p.posicion)
        FILTER (WHERE p.id IS NOT NULL) AS personas
    FROM recargas r
    LEFT JOIN recarga_personas p ON p.recarga_id=r.id
    LEFT JOIN empleados e ON e.id=p.empleado_id
    LEFT JOIN recibos rc ON rc.id=p.recibo_id
    WHERE r.fecha BETWEEN $1 AND $2
    GROUP BY r.id ORDER BY r.fecha DESC, r.fila DESC`, [desde, hasta]);
  res.json(rows);
}));

// ---------- Liquidaciones ----------
app.get('/api/liquidaciones/preview', h(async (req, res) => {
  if (req.query.sincronizar !== '0') {
    try { await planilla.sincronizar(); } catch (e) { console.error('Sincronización falló:', e.message); }
  }
  res.json(await liq.calcular(req.query.viernes || viernesActual(hoyAR())));
}));
app.post('/api/liquidaciones', h(async (req, res) => {
  const { viernes, excluir } = req.body || {};
  periodoSemana(viernes, true);
  res.json(await liq.confirmar(viernes, { excluir: excluir || [] }));
}));
app.get('/api/liquidaciones', h(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT l.*, count(r.id)::int AS recibos, min(r.numero) AS desde_numero, max(r.numero) AS hasta_numero
    FROM liquidaciones l LEFT JOIN recibos r ON r.liquidacion_id=l.id
    GROUP BY l.id ORDER BY l.id DESC`);
  res.json(rows);
}));
app.post('/api/liquidaciones/:id/anular', h(async (req, res) => res.json(await liq.anular(Number(req.params.id)))));

// ---------- Recibos ----------
app.get('/api/anotaciones', h(async (req, res) => res.json(await anotaciones.listar())));
app.get('/api/anotaciones/adjuntos/:id', h(async (req, res) => {
  const a = await anotaciones.obtenerAdjunto(Number(req.params.id));
  const inline = a.tipo.startsWith('image/') && req.query.descargar !== '1';
  const nombre = encodeURIComponent(a.nombre).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  res.set({ 'Content-Type': a.tipo, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${nombre}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  res.send(a.contenido);
}));
app.post('/api/anotaciones', h(async (req, res) => res.json(await anotaciones.guardar(null, req.body || {}))));
app.put('/api/anotaciones/:id', h(async (req, res) => res.json(await anotaciones.guardar(Number(req.params.id), req.body || {}))));
app.delete('/api/anotaciones/:id', h(async (req, res) => res.json(await anotaciones.eliminar(Number(req.params.id)))));
app.get('/api/otros', h(async (req, res) => res.json(await otros.listar())));
app.get('/api/conceptos', h(async (req, res) => res.json(await conceptos.listar())));
app.post('/api/conceptos', h(async (req, res) => res.json(await conceptos.guardar(null, req.body || {}))));
app.put('/api/conceptos/:id', h(async (req, res) => res.json(await conceptos.guardar(Number(req.params.id), req.body || {}))));
app.delete('/api/conceptos/:id', h(async (req, res) => res.json(await conceptos.eliminar(Number(req.params.id)))));
app.post('/api/otros', h(async (req, res) => res.json(await otros.guardar(null, req.body || {}))));
app.put('/api/otros/:id', h(async (req, res) => res.json(await otros.guardar(Number(req.params.id), req.body || {}))));
app.delete('/api/otros/:id', h(async (req, res) => res.json(await otros.eliminar(Number(req.params.id)))));
app.get('/api/otros-liquidaciones/preview', h(async (req, res) => res.json(await otros.calcular(req.query.viernes))));
app.post('/api/otros-liquidaciones', h(async (req, res) => res.json(await otros.confirmar(req.body?.viernes, req.body?.excluir || []))));
app.get('/api/recibos', h(async (req, res) => res.json(await recibos.listar(req.query))));
app.post('/api/recibos', h(async (req, res) => res.json(await recibos.crearOtros(req.body || {}))));
app.post('/api/recibos/:id/anular', h(async (req, res) => res.json(await recibos.anularRecibo(Number(req.params.id)))));

// ---------- Informe ----------
app.get('/api/informe', h(async (req, res) => res.json(await liq.informeMensual(Number(req.query.anio), Number(req.query.mes), req.query.validas))));
app.get('/api/recargas-anuales', h(async (req, res) => res.json(await informeAnual(Number(req.query.anio), req.query.validas, req.query.sucursal_id))));

// ---------- Impresión (HTML listo para imprimir / guardar como PDF) ----------
app.get('/imprimir/recibos', h(async (req, res) => {
  const q = { ...req.query };
  if (q.ids) q.ids = String(q.ids).split(',').filter(Boolean);
  if (!q.ids && !q.liquidacion_id && !q.lote) throw new Error('Indicá qué recibos imprimir');
  const lista = (await recibos.listar(q)).sort((a, b) => a.numero - b.numero);
  res.type('html').send(recibosHTML(lista, { copias: Number(req.query.copias) === 2 ? 2 : 1 }));
}));
app.get('/imprimir/informe', h(async (req, res) => {
  res.type('html').send(informeHTML(await liq.informeMensual(Number(req.query.anio), Number(req.query.mes), req.query.validas)));
}));

require('./horas-extras').registrar(app, h);
require('./fichaya').registrar(app, h);

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  migrate()
    .then(() => app.listen(PORT, () => console.log(`Escuchando en :${PORT}`)))
    .catch((e) => { console.error('No se pudo iniciar:', e); process.exit(1); });
}

module.exports = { app };
