const elegibilidad = require('./extras-elegibilidad');
const { mesValido } = require('./horas-extras');
const { pool } = require('./db');
const altas = require('./fichaya-altas');
const { REGLAS_DEFAULT, validarReglas, calcularMes, validarCalendario } = require('./fichaya-jornadas');

// Mismo alcance que GET /api/v1/external/horas-extras de Fichaya (nombres normalizados).
const SECTORES = ['operaciones','almacen','logistica'];

function calcularImportes(datos, tarifas, asignaciones, calculo = calcularMes(datos, REGLAS_DEFAULT)) {
 const resumen = datos.resumen.map((r) => {
   const tarifa = tarifas.find((t) => t.id === asignaciones.find((a) => a.empleado_id === r.empleado_id)?.tarifa_id);
   const politica = elegibilidad.evaluar(r, tarifa);
   const minutos = calculo.dias.filter(d => !d.fuera_periodo && d.empleado_id === r.empleado_id && d.sucursal_id === r.sucursal_id).reduce((s,d) => s+(d.extras ?? 0),0);
   return {...r, ...politica, minutos_a_liquidar:politica.habilitado_pago ? minutos : 0, tarifa_id:politica.tarifa_compatible ? tarifa.id : null, valor_hora:politica.tarifa_compatible ? tarifa.importe : null, importe:!politica.habilitado_pago ? 0 : politica.tarifa_compatible ? Math.round(minutos*Number(tarifa.importe)/60*100)/100 : null, tarifas_permitidas:tarifas.filter(t => elegibilidad.evaluar(r,t).tarifa_compatible).map(t => t.id)};
 });
 return {...datos, resumen, tarifas, calculo};
}

function configuracion() {
 const base = process.env.FICHAYA_BASE_URL || 'https://control-asistencia.up.railway.app';
 const username = process.env.FICHAYA_USERNAME || '';
 const password = process.env.FICHAYA_PASSWORD || '';
 const empresa = Number(process.env.FICHAYA_EMPRESA_ID);
 const faltantes = [];
 if (!username) faltantes.push('FICHAYA_USERNAME');
 if (!password) faltantes.push('FICHAYA_PASSWORD');
 if (!Number.isSafeInteger(empresa) || empresa <= 0) faltantes.push('FICHAYA_EMPRESA_ID');
 const url = new URL(base);
 if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) throw new Error('FICHAYA_BASE_URL debe usar HTTPS (HTTP solo en localhost)');
 return { base: url.origin, username, password, empresa, faltantes };
}

function rangoMes(mes) {
 mesValido(mes);
 const [anio,numero] = mes.split('-').map(Number);
 return { fecha_desde: mes+'-01', fecha_hasta: new Date(Date.UTC(anio,numero,0)).toISOString().slice(0,10) };
}

function resumir(payload, empresa, rango) {
 if (!payload || !Array.isArray(payload.data) || payload.count !== payload.data.length || payload.fecha_desde !== rango.fecha_desde || payload.fecha_hasta !== rango.fecha_hasta) throw new Error('Respuesta incompleta de Fichaya');
 const grupos = new Map(), claves = new Set();
 const campos = ['minutos_programados','minutos_fichados','minutos_trabajados','minutos_ordinarios','minutos_excedente','minutos_extras_aprobados'];
 const normalizar = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
 const dias = payload.data.map((r) => {
   if (r.empresa_id !== empresa || !Number.isSafeInteger(r.empleado_id) || !Number.isSafeInteger(r.sucursal_id) || !SECTORES.includes(normalizar(r.sector_nombre)) || !['casa central','dolores'].includes(normalizar(r.sucursal_nombre)) || !/^\d{4}-\d{2}-\d{2}$/.test(r.fecha) || r.fecha < rango.fecha_desde || r.fecha > rango.fecha_hasta) throw new Error('Fichaya devolvió datos fuera del alcance solicitado');
   const key = `${r.empleado_id}|${r.fecha}`;
   if (claves.has(key)) throw new Error('Fichaya devolvió jornadas duplicadas');
   claves.add(key);
   for (const campo of campos) if (!Number.isFinite(r[campo]) || r[campo] < 0) throw new Error('Fichaya devolvió minutos inválidos');
   // Solo conservamos los campos necesarios para la consulta de horas.
   const dia = { empleado_id:r.empleado_id, sucursal_id:r.sucursal_id, sucursal:r.sucursal_nombre, legajo:r.legajo, empleado:[r.apellido,r.nombre].filter(Boolean).join(', '), fecha:r.fecha, estado_jornada:r.estado_jornada, estado_horas_extras:r.estado_horas_extras, observacion:r.observacion || '' };
   dia.tramos = r.tramos;
   dia.empresa_id = r.empresa_id;
   dia.sector_id = r.sector_id;
   dia.sector_nombre = r.sector_nombre;
   dia.ingreso = r.ingreso;
   dia.egreso = r.egreso;
   dia.horas_totales = r.horas_totales;
   dia.cantidad_tramos = r.cantidad_tramos;
   campos.forEach((campo) => { dia[campo] = r[campo]; });
   const grupoKey = `${r.empleado_id}|${r.sucursal_id}`;
   const grupo = grupos.get(grupoKey) || { empleado_id:dia.empleado_id, sucursal_id:dia.sucursal_id, sucursal:dia.sucursal, legajo:dia.legajo, empleado:dia.empleado, sector_nombre:dia.sector_nombre, dias:0, revisar:0, pendientes:0, ...Object.fromEntries(campos.map((c) => [c,0])) };
   // No atribuir todo el mes a Almacén si la fuente mezcla sectores.
   if (normalizar(grupo.sector_nombre) !== normalizar(dia.sector_nombre)) grupo.sector_nombre = 'Sector por revisar';
   campos.forEach((campo) => { grupo[campo] += r[campo]; });
   grupo.dias++; grupo.revisar += r.estado_jornada === 'revisar' ? 1 : 0;
   grupo.pendientes += ['pendiente','visto_jefe'].includes(r.estado_horas_extras) ? 1 : 0;
   grupos.set(grupoKey,grupo); return dia;
 });
 return { ...rango, calculado_at:payload.calculado_at, fuente:'calculo_en_vivo', consultado_at:new Date().toISOString(), resumen:[...grupos.values()].sort((a,b) => a.empleado.localeCompare(b.empleado,'es')), dias };
}

function crearCliente(fetchImpl = fetch, leerConfig = configuracion) {
 let token = '', vence = 0, loginPendiente;
 const cache = new Map(), pendientes = new Map();
 async function solicitud(url, options) {
   try { return await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)}); }
   catch { throw new Error('No se pudo conectar con Fichaya. Intentá nuevamente'); }
 }
 async function login(cfg) {
   if (token && Date.now() < vence) return token;
   if (!loginPendiente) loginPendiente = (async () => {
     const res = await solicitud(cfg.base+'/api/v1/external/auth/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:cfg.username,password:cfg.password})});
     if (!res.ok) throw new Error(`No se pudo autenticar con Fichaya (HTTP ${res.status}). Revisá las credenciales del servidor`);
     const data = await res.json();
     if (typeof data.access_token !== 'string' || !data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new Error('Respuesta de autenticación de Fichaya inválida');
     token=data.access_token; vence=Date.now()+Math.max(0,data.expires_in-30)*1000; return token;
   })().finally(() => { loginPendiente=null; });
   return loginPendiente;
 }
 async function consultar(mes) {
   const rango=rangoMes(mes), cfg=leerConfig();
   if (cfg.faltantes.length) throw Object.assign(new Error('Falta configurar '+cfg.faltantes.join(', ')),{status:503});
   const key=`${cfg.base}|${cfg.empresa}|${mes}`;
   const anterior=cache.get(key);
   if (anterior && Date.now()-anterior.tiempo < 60000) return anterior.datos;
   if (pendientes.has(key)) return pendientes.get(key);
   const tarea=(async () => {
     const url=new URL(cfg.base+'/api/v1/external/horas-extras');
     Object.entries({...rango,empresa_id:cfg.empresa}).forEach(([k,v]) => url.searchParams.set(k,v));
     let res;
     for(let intento=0; intento<2; intento++) {
       const bearer=await login(cfg);
       res=await solicitud(url,{headers:{Authorization:'Bearer '+bearer}});
       if(res.status!==401) break;
       token=''; vence=0;
     }
     if(!res.ok) throw Object.assign(new Error(res.status===429 ? 'Fichaya alcanzó el límite de consultas. Esperá un minuto y volvé a intentar' : `No se pudieron consultar las horas en Fichaya (HTTP ${res.status})`),{status:502});
     const datos=resumir(await res.json(),cfg.empresa,rango);
     if(cache.size>=24) cache.delete(cache.keys().next().value);
     cache.set(key,{tiempo:Date.now(),datos}); return datos;
   })().finally(() => pendientes.delete(key));
   pendientes.set(key,tarea); return tarea;
 }
 async function consultarCalendario(mes) {
   const rango=rangoMes(mes), cfg=leerConfig();
   if(cfg.faltantes.length) throw new Error('Falta configurar '+cfg.faltantes.join(', '));
   const registros=[];
   let paginas=1, total=null;
   for(let pagina=1;pagina<=paginas;pagina++) {
     const url=new URL(cfg.base+'/api/v1/external/dias-no-laborables');
     Object.entries({...rango,empresa_id:cfg.empresa,page:pagina,per_page:500}).forEach(([k,v])=>url.searchParams.set(k,v));
     let res;
     for(let intento=0;intento<2;intento++) {
       res=await solicitud(url,{headers:{Authorization:'Bearer '+await login(cfg)}});
       if(res.status!==401) break;
       token=''; vence=0;
     }
     if(!res.ok) throw new Error(`No se pudo consultar el calendario de Fichaya (HTTP ${res.status})`);
     const p=await res.json(), pag=p.pagination;
     if(!Array.isArray(p.data) || !pag || pag.page!==pagina || !Number.isInteger(pag.total) || pag.total<0 || pag.total>10000 || !Number.isInteger(pag.pages) || pag.pages<0 || pag.pages>100 || (total!==null && total!==pag.total) || (pagina>1 && pag.pages!==paginas) || (pag.total>0 && !p.data.length)) throw new Error('Calendario incompleto de Fichaya');
     total=pag.total; paginas=pag.pages; registros.push(...p.data);
   }
   if(registros.length!==total) throw new Error('Calendario incompleto de Fichaya');
   return validarCalendario(registros,mes,cfg.empresa);
 }
 return {consultar,consultarCalendario};
}
function registrar(app,h) {
 const cliente=crearCliente();
 const consultarHabilitados=async(mes)=>{
   const datos=await cliente.consultar(mes);
   const personal=(await pool.query('SELECT legajo,puesto,extras_autorizado FROM empleados')).rows;
   return elegibilidad.filtrarHabilitados(elegibilidad.vincular(datos,personal));
 };
 app.get('/api/fichaya/altas',h(async(req,res)=>{
   const datos=await consultarHabilitados(mesValido(req.query.mes));
   const guardadas=await altas.leerAltas(configuracion().empresa);
   res.set('Cache-Control','no-store').json({inicio_general:altas.INICIO,empleados:altas.catalogo(datos).map((e)=>({...e,fecha_inicio:guardadas.find((a)=>a.empleado_id===e.empleado_id)?.fecha_inicio || ''}))});
 }));
 app.post('/api/fichaya/altas/preview',h(async(req,res)=>{
   const datos=await consultarHabilitados(mesValido(req.body?.mes));
   res.json({items:altas.prepararImportacion(req.body?.csv,altas.catalogo(datos))});
 }));
 app.put('/api/fichaya/altas',h(async(req,res)=>{
   const datos=await consultarHabilitados(mesValido(req.body?.mes));
   res.json(await altas.guardarAltas(configuracion().empresa,req.body?.items,altas.catalogo(datos)));
 }));
 const claveReglas = (mes) => {
   const cfg = configuracion();
   if (!Number.isSafeInteger(cfg.empresa) || cfg.empresa <= 0) throw new Error('Falta configurar FICHAYA_EMPRESA_ID');
   return `fichaya_reglas_${cfg.empresa}_${mesValido(mes)}`;
 };
 const leerReglas = async (mes) => {
   const { rows } = await pool.query('SELECT valor FROM config WHERE clave=$1', [claveReglas(mes)]);
   return validarReglas(rows.length ? JSON.parse(rows[0].valor) : { ...REGLAS_DEFAULT }, mes);
 };
 app.get('/api/fichaya/reglas', h(async (req,res) => {
   res.set('Cache-Control','no-store').json(await leerReglas(req.query.mes));
 }));
 app.get('/api/fichaya/calendario', h(async (req,res) => {
   res.set('Cache-Control','no-store').json({registros:await cliente.consultarCalendario(mesValido(req.query.mes))});
 }));
 app.put('/api/fichaya/reglas', h(async (req,res) => {
   const clave = claveReglas(req.body?.mes), reglas = validarReglas(req.body?.reglas, req.body?.mes);
   validarCalendario(reglas.calendario_fichaya,req.body.mes,configuracion().empresa);
   await pool.query('INSERT INTO config(clave,valor) VALUES ($1,$2) ON CONFLICT(clave) DO UPDATE SET valor=EXCLUDED.valor', [clave, JSON.stringify(reglas)]);
   res.json(reglas);
 }));
 app.get('/api/fichaya/estado',h(async (req,res) => {
   const cfg=configuracion(); res.set('Cache-Control','no-store').json({configurado:!cfg.faltantes.length,faltantes:cfg.faltantes});
 }));
 const obtenerHoras = async (mes) => {
   mesValido(mes); const cfg=configuracion();
   const datos=altas.aplicarAltas(await cliente.consultar(mes),await altas.leerAltas(cfg.empresa));
   const [tarifas,asignaciones,empleados]=await Promise.all([
     pool.query('SELECT * FROM extras_tarifas WHERE mes=$1 ORDER BY tipo',[mes]),
     pool.query('SELECT empleado_id::float8 AS empleado_id,tarifa_id FROM extras_fichaya_tarifas WHERE empresa_id=$1 AND mes=$2',[cfg.empresa,mes]),
     pool.query('SELECT legajo,puesto,extras_autorizado FROM empleados')
   ]);
   const reglas = await leerReglas(mes);
   const resultado=calcularImportes(elegibilidad.vincular(datos,empleados.rows),tarifas.rows,asignaciones.rows,calcularMes(datos,reglas));
   return elegibilidad.filtrarHabilitados(resultado);
 };
 app.get('/api/fichaya/horas',h(async(req,res)=>res.set('Cache-Control','no-store').json(await obtenerHoras(req.query.mes))));
 app.get('/api/fichaya/excel',h(async(req,res)=>{
   const mes=mesValido(req.query.mes);
   const buffer=await require('./fichaya-excel').generarExcel(await obtenerHoras(mes),{sucursal:req.query.sucursal,busqueda:req.query.busqueda});
   res.set({'Cache-Control':'no-store','Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename=horas-extras-${mes}.xlsx`}).send(buffer);
 }));
 app.put('/api/fichaya/tarifa',h(async (req,res) => {
   const mes=mesValido(req.body?.mes), empleado=Number(req.body?.empleado_id), tarifa=Number(req.body?.tarifa_id), cfg=configuracion();
   if (!Number.isSafeInteger(empleado) || empleado<=0 || !Number.isSafeInteger(tarifa) || tarifa<0) throw new Error('Empleado o tarifa inválidos');
   const datos=await cliente.consultar(mes);
   if (!datos.resumen.some((r) => r.empleado_id===empleado)) throw new Error('Empleado fuera del período o de Logística');
   if (!tarifa) await pool.query('DELETE FROM extras_fichaya_tarifas WHERE empresa_id=$1 AND empleado_id=$2 AND mes=$3',[cfg.empresa,empleado,mes]);
   else {
     const personal = (await pool.query('SELECT legajo,puesto,extras_autorizado FROM empleados')).rows;
     const persona = elegibilidad.vincular(datos,personal).resumen.find(r => r.empleado_id === empleado);
     const t = (await pool.query('SELECT * FROM extras_tarifas WHERE id=$1 AND mes=$2',[tarifa,mes])).rows[0];
     const politica = elegibilidad.evaluar(persona,t);
     if (!politica.tarifa_compatible) throw new Error(politica.motivo_pago);
     const result=await pool.query(`INSERT INTO extras_fichaya_tarifas(empresa_id,empleado_id,mes,tarifa_id)
       SELECT $1,$2,$3,id FROM extras_tarifas WHERE id=$4 AND mes=$3
       ON CONFLICT(empresa_id,empleado_id,mes) DO UPDATE SET tarifa_id=EXCLUDED.tarifa_id`,[cfg.empresa,empleado,mes,tarifa]);
     if (!result.rowCount) throw new Error('Tarifa inexistente para ese mes');
   }
   res.json({ok:true});
 }));
}
module.exports={registrar,crearCliente,resumir,rangoMes,calcularImportes};
