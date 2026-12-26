const elegibilidad = require('./extras-elegibilidad');
const { pool, tx } = require('./db');

const SCHEMA = `
ALTER TABLE empleados ADD COLUMN IF NOT EXISTS sector TEXT NOT NULL DEFAULT '';
ALTER TABLE empleados ADD COLUMN IF NOT EXISTS extras_autorizado BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS extras_tarifas (
 id SERIAL PRIMARY KEY, mes TEXT NOT NULL, tipo TEXT NOT NULL,
 importe NUMERIC(14,2) NOT NULL CHECK (importe > 0), UNIQUE(mes,tipo)
);
CREATE TABLE IF NOT EXISTS extras_jornadas (
 id SERIAL PRIMARY KEY, fecha DATE NOT NULL, empleado_id INT NOT NULL REFERENCES empleados(id),
 sucursal_id INT NOT NULL REFERENCES sucursales(id), tarifa_id INT NOT NULL REFERENCES extras_tarifas(id),
 tramos JSONB NOT NULL, observaciones TEXT NOT NULL DEFAULT '', UNIQUE(fecha,empleado_id)
);
CREATE TABLE IF NOT EXISTS extras_cierres (
 mes TEXT PRIMARY KEY, detalle JSONB NOT NULL, creado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS extras_fichaya_tarifas (
 empresa_id BIGINT NOT NULL, empleado_id BIGINT NOT NULL, mes TEXT NOT NULL,
 tarifa_id INT NOT NULL REFERENCES extras_tarifas(id) ON DELETE CASCADE,
 PRIMARY KEY(empresa_id,empleado_id,mes)
);`;
function mesValido(mes) {
 if (!/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(mes || '')) throw new Error('Mes inválido');
 return mes;
}
function calcularJornada(fecha, tramos) {
 const d = new Date(fecha + 'T00:00:00Z');
 if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== fecha) throw new Error('Fecha inválida');
 mesValido(fecha.slice(0,7));
 if (d.getUTCDay() === 0) throw new Error('Domingos: falta definir la regla de liquidación');
 if (!Array.isArray(tramos) || !tramos.length || tramos.length > 8) throw new Error('Ingresá entre 1 y 8 tramos');
 const minutos = (h) => {
   if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h || '')) throw new Error('Horario inválido');
   return Number(h.slice(0,2))*60 + Number(h.slice(3));
 };
 const rangos = tramos.map((t) => {
   const inicio = minutos(t.inicio), fin = minutos(t.fin) + (t.dia_siguiente === true ? 1440 : 0);
   if (fin <= inicio || fin-inicio > 1440) throw new Error('La salida debe ser posterior al ingreso (máximo 24 horas)');
   return { inicio, fin };
 }).sort((a,b) => a.inicio-b.inicio);
 let trabajados = 0;
 rangos.forEach((t,i) => {
   if (i && t.inicio < rangos[i-1].fin) throw new Error('Los tramos no pueden superponerse');
   trabajados += t.fin-t.inicio;
 });
 if (trabajados > 1440) throw new Error('La jornada supera 24 horas');
 const normales = Math.min(trabajados, d.getUTCDay() === 6 ? 240 : 480);
 return { trabajados, normales, extras: trabajados-normales };
}
async function bloqueado(c, mes) {
 const { rowCount } = await c.query('SELECT mes FROM extras_cierres WHERE mes=$1', [mes]);
 if (rowCount) throw new Error('El mes está liquidado. Reabrilo para modificarlo');
}
// Serializa cierres y modificaciones para evitar liquidar datos a medio actualizar.
async function escribir(fn) { return tx(async (c) => { await c.query('SELECT pg_advisory_xact_lock(762041)'); return fn(c); }); }
async function informe(mes, c = pool) {
 mesValido(mes);
 const { rows: [cierre] } = await c.query('SELECT * FROM extras_cierres WHERE mes=$1', [mes]);
 if (cierre) return { ...cierre.detalle, cerrado: true, creado: cierre.creado };
 const { rows } = await c.query(`SELECT j.*, e.nombre AS empleado, e.puesto, e.sector, e.extras_autorizado, s.nombre AS sucursal, t.tipo, t.importe AS valor_hora
 FROM extras_jornadas j JOIN empleados e ON e.id=j.empleado_id JOIN sucursales s ON s.id=j.sucursal_id
 JOIN extras_tarifas t ON t.id=j.tarifa_id WHERE to_char(j.fecha,'YYYY-MM')=$1 ORDER BY j.fecha,e.nombre`, [mes]);
 const jornadas = rows.filter(j=>elegibilidad.evaluar(j).habilitado_pago).map((j) => { const calc = calcularJornada(j.fecha,j.tramos); const politica = elegibilidad.evaluar(j,{tipo:j.tipo}); return { ...j, ...calc, ...politica, importe: politica.tarifa_compatible ? Math.round(calc.extras*j.valor_hora/60*100)/100 : 0 }; });
 const grupos = new Map();
 for (const j of jornadas) {
   const key = `${j.empleado_id}|${j.sucursal_id}`;
   const g = grupos.get(key) || { empleado_id: j.empleado_id, sucursal_id: j.sucursal_id, empleado: j.empleado, sucursal: j.sucursal, trabajados: 0, extras: 0, centavos: 0 };
   g.trabajados += j.trabajados; g.extras += j.extras; g.centavos += Math.round(j.importe*100); grupos.set(key,g);
 }
 const resumen = [...grupos.values()].map((g) => ({ ...g, importe: g.centavos/100 }));
 return { mes, cerrado: false, jornadas, resumen, total: resumen.reduce((s,g) => s+g.centavos,0)/100 };
}
function registrar(app,h) {
 const base = '/api/horas-extras';
 app.get(base+'/empleados', h(async(req,res) => res.json((await pool.query('SELECT * FROM empleados ORDER BY nombre')).rows.map(e => ({...e,...elegibilidad.evaluar(e)})))));
 app.get(base, h(async (req,res) => res.json(await informe(req.query.mes))));
 app.get(base+'/tarifas', h(async (req,res) => res.json((await pool.query('SELECT * FROM extras_tarifas WHERE mes=$1 ORDER BY tipo', [mesValido(req.query.mes)])).rows)));
 app.get(base+'/tarifas/estado', h(async (req,res) => {
   const mes=mesValido(req.query.mes);
   const {rowCount}=await pool.query('SELECT mes FROM extras_cierres WHERE mes=$1',[mes]);
   res.json({mes,cerrado:rowCount>0});
 }));
 for (const method of ['post','put']) {
   app[method](base+'/tarifas'+(method === 'put' ? '/:id' : ''), h(async (req,res) => res.json(await escribir(async (c) => {
     const b = req.body || {}, mes = mesValido(b.mes), tipo = String(b.tipo || '').trim().replace(/\s+/g,' ').toUpperCase(), importe = Number(b.importe);
     if (!tipo || tipo.length > 100) throw new Error('Ingresá un tipo de puesto de hasta 100 caracteres');
     if (!Number.isFinite(importe) || importe <= 0 || importe > 999999999 || Math.round(importe*100) === 0) throw new Error('Importe por hora extra inválido');
     await bloqueado(c,mes);
     if (method === 'put') {
       const { rows: [old] } = await c.query('SELECT * FROM extras_tarifas WHERE id=$1', [req.params.id]);
       if (!old || old.mes !== mes) throw new Error('Tarifa inexistente para ese mes');
     }
     const result = method === 'post'
       ? await c.query('INSERT INTO extras_tarifas(mes,tipo,importe) VALUES ($1,$2,$3) RETURNING *',[mes,tipo,importe])
       : await c.query('UPDATE extras_tarifas SET tipo=$2,importe=$3 WHERE id=$1 RETURNING *',[req.params.id,tipo,importe]);
     return result.rows[0];
   }))));
   app[method](base+'/jornadas'+(method === 'put' ? '/:id' : ''), h(async (req,res) => res.json(await escribir(async (c) => {
     const b = req.body || {}; calcularJornada(b.fecha,b.tramos);
     const mes = b.fecha.slice(0,7); await bloqueado(c,mes);
     if (![1,2].includes(Number(b.sucursal_id))) throw new Error('Elegí Casa Central o Dolores');
     const { rows: [tarifa] } = await c.query('SELECT * FROM extras_tarifas WHERE id=$1 AND mes=$2',[b.tarifa_id,mes]);
     if (!tarifa) throw new Error('Cargá el importe del tipo de puesto para el mes de la jornada');
     const persona = (await c.query('SELECT * FROM empleados WHERE id=$1',[b.empleado_id])).rows[0];
     const politica = elegibilidad.evaluar(persona,tarifa);
     if (!politica.tarifa_compatible) throw new Error(politica.motivo_pago);
     if (method === 'put') {
       const { rows: [old] } = await c.query('SELECT fecha FROM extras_jornadas WHERE id=$1',[req.params.id]);
       if (!old) throw new Error('Jornada inexistente');
       await bloqueado(c,old.fecha.slice(0,7));
     }
     const obs = String(b.observaciones || '').trim();
     if (obs.length > 2000) throw new Error('Observaciones demasiado largas');
     const vals = [b.fecha,b.empleado_id,b.sucursal_id,b.tarifa_id,JSON.stringify(b.tramos),obs];
     const result = method === 'post'
       ? await c.query('INSERT INTO extras_jornadas(fecha,empleado_id,sucursal_id,tarifa_id,tramos,observaciones) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',vals)
       : await c.query('UPDATE extras_jornadas SET fecha=$1,empleado_id=$2,sucursal_id=$3,tarifa_id=$4,tramos=$5,observaciones=$6 WHERE id=$7 RETURNING *',[...vals,req.params.id]);
     return result.rows[0];
   }))));
 }
 for (const recurso of ['tarifas','jornadas']) app.delete(base+'/'+recurso+'/:id', h(async (req,res) => res.json(await escribir(async (c) => {
   const table = recurso === 'tarifas' ? 'extras_tarifas' : 'extras_jornadas';
   const { rows: [old] } = await c.query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`,[req.params.id]);
   if (!old) throw new Error('Registro inexistente');
   await bloqueado(c,old.mes || old.fecha.slice(0,7));
   if(recurso==='tarifas') {
     const {rows:[uso]}=await c.query(`SELECT EXISTS(SELECT 1 FROM extras_jornadas WHERE tarifa_id=$1)
       OR EXISTS(SELECT 1 FROM extras_fichaya_tarifas WHERE tarifa_id=$1) AS usada`,[req.params.id]);
     if(uso.usada) throw new Error('La tarifa está en uso por jornadas o empleados. Quitá sus asignaciones antes de eliminarla');
   }
   await c.query(`DELETE FROM ${table} WHERE id=$1`,[req.params.id]); return { ok: true };
 }))));
 app.post(base+'/cerrar', h(async (req,res) => res.json(await escribir(async (c) => {
   const mes = mesValido(req.body?.mes); await bloqueado(c,mes);
   const p = await informe(mes,c);
   if (!p.jornadas.length) throw new Error('No hay jornadas para liquidar');
   if (p.jornadas.some(j => j.habilitado_pago && j.extras > 0 && !j.tarifa_compatible)) throw new Error('Hay empleados habilitados con extras sin tarifa compatible. Corregí sus jornadas antes de cerrar');
   await c.query('INSERT INTO extras_cierres(mes,detalle) VALUES ($1,$2)',[mes,JSON.stringify(p)]); return { ...p,cerrado:true };
 }))));
 app.post(base+'/reabrir', h(async (req,res) => res.json(await escribir(async (c) => {
   await c.query('DELETE FROM extras_cierres WHERE mes=$1',[mesValido(req.body?.mes)]); return { ok:true };
 }))));
}
module.exports = { SCHEMA, calcularJornada, mesValido, informe, registrar };
