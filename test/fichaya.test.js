const test=require('node:test');
const assert=require('node:assert/strict');
const {crearCliente,resumir,rangoMes}=require('../src/fichaya');
const {calcularImportes}=require('../src/fichaya');

test('importes: solo aprobadas sin revisar, tarifa mensual y ausencia explícita de valor',()=>{
 const resumen=[{empleado_id:1,sucursal_id:10},{empleado_id:2,sucursal_id:10}].map(r=>({...r,puesto:'ANALISTA DE LOGISTICA'}));
 const dia={empleado_id:1,sucursal_id:10,estado_jornada:'ok',minutos_extras_aprobados:90};
 const datos={resumen,dias:[
   {...dia,estado_horas_extras:'aprobada'},
   {...dia,estado_horas_extras:'liquidada'},
   {...dia,estado_horas_extras:'compensada'},
   {...dia,estado_horas_extras:'pendiente'},
   {...dia,estado_horas_extras:'aprobada',estado_jornada:'revisar'},
   {...dia,empleado_id:2,estado_horas_extras:'aprobada'}
 ]};
 const p=calcularImportes(datos,[{id:5,importe:1000,tipo:'ANALISTA DE LOGISTICA'}],[{empleado_id:1,tarifa_id:5}]);
 assert.equal(p.resumen[0].minutos_a_liquidar,90);
 assert.equal(p.resumen[0].importe,1500);
 assert.equal(p.resumen[1].minutos_a_liquidar,90);
 assert.equal(p.resumen[1].importe,null);
 assert.equal(calcularImportes(datos,[],[{empleado_id:1,tarifa_id:5}]).resumen[0].importe,null);
 assert.equal(datos.resumen[0].importe,undefined);
});
const rango=rangoMes('2026-12');
const fila={empresa_id:1,empleado_id:7,sucursal_id:10,sucursal_nombre:'Casa Central',sector_nombre:'Logística',nombre:'Juan',apellido:'Pérez',legajo:'007',fecha:'2026-12-01',minutos_programados:480,minutos_fichados:540,minutos_trabajados:540,minutos_ordinarios:480,minutos_excedente:60,minutos_extras_aprobados:0,estado_jornada:'ok',estado_horas_extras:'pendiente'};
const payload=(data=[fila]) => ({...rango,data,count:data.length,calculado_at:'2026-12-08T10:00:00'});
const cfg=() => ({base:'https://fichaya.example',username:'tecnico',password:'secreto',empresa:1,faltantes:[]});
const respuesta=(data,status=200) => ({ok:status>=200&&status<300,status,json:async()=>data});

test('calendario recorre páginas, mantiene ámbitos y renueva token ante 401',async()=>{
 const registros=[{id:1,fecha:'2026-12-24',motivo:null,empresa_id:0,sucursal_id:0,sector_id:0},{id:2,fecha:'2026-12-24',motivo:'Cierre',empresa_id:1,sucursal_id:2,sector_id:3}];
 let intentos=0,logins=0;
 const cliente=crearCliente(async(url)=>{
   if(String(url).endsWith('/auth/token')) {logins++;return respuesta({access_token:'t',expires_in:3600});}
   const u=new URL(url),page=Number(u.searchParams.get('page'));
   assert.equal(u.pathname,'/api/v1/external/dias-no-laborables');
   assert.equal(u.searchParams.get('empresa_id'),'1');
   assert.equal(u.searchParams.get('fecha_hasta'),'2026-12-31');
   if(intentos++===0) return respuesta({},401);
   return respuesta({data:[registros[page-1]],pagination:{page,per_page:1,total:2,pages:2}});
 },cfg);
 assert.deepEqual(await cliente.consultarCalendario('2026-12'),registros);
 assert.equal(logins,2);
});

test('calendario rechaza páginas incompletas, fechas ajenas y registros de otra empresa',async()=>{
 const fila={id:1,fecha:'2026-12-25',motivo:'Navidad',empresa_id:1,sucursal_id:0,sector_id:0};
 for(const contenido of [
   {data:[fila],pagination:{page:1,total:2,pages:1}},
   {data:[{...fila,empresa_id:2}],pagination:{page:1,total:1,pages:1}},
   {data:[{...fila,fecha:'2027-01-01'}],pagination:{page:1,total:1,pages:1}},
 ]) {
   const c=crearCliente(async(url)=>String(url).endsWith('/auth/token')?respuesta({access_token:'t',expires_in:3600}):respuesta(contenido),cfg);
   await assert.rejects(c.consultarCalendario('2026-12'),/Calendario/);
 }
 const vacio=crearCliente(async(url)=>String(url).endsWith('/auth/token')?respuesta({access_token:'t',expires_in:3600}):respuesta({data:[],pagination:{page:1,total:0,pages:0}}),cfg);
 assert.deepEqual(await vacio.consultarCalendario('2026-12'),[]);
});

test('conserva tramos de Fichaya para calcular horas con las reglas locales', () => {
 const tramos=[{ingreso:'2026-12-01T07:00:00',egreso:'2026-12-01T17:00:00',completo:true,automatico:false,minutos:600,horas:10}];
 const datos=resumir(payload([{...fila,tramos,horas_totales:10,cantidad_tramos:1}]),1,rango);
 assert.deepEqual(datos.dias[0].tramos,tramos);
 assert.equal(datos.dias[0].horas_totales,10);
 const {calcularMes,REGLAS_DEFAULT}=require('../src/fichaya-jornadas');
 assert.equal(calcularMes(datos,REGLAS_DEFAULT).resumen[0].extras,120);
});
test('rango mensual y resumen: mantiene ceros, revisiones y separa aprobadas de excedente',()=>{
 assert.equal(rangoMes('2028-02').fecha_hasta,'2028-02-29');
 assert.throws(()=>rangoMes('2026-13'),/Mes/);
 const p=resumir(payload([fila,{...fila,fecha:'2026-12-02',minutos_extras_aprobados:60,estado_horas_extras:'compensada'}, {...fila,empleado_id:8,minutos_excedente:0,minutos_trabajados:0,minutos_fichados:0,minutos_ordinarios:0,estado_jornada:'revisar',estado_horas_extras:'sin_extras'}]),1,rango);
 assert.equal(p.resumen.length,2);
 assert.equal(p.resumen[0].minutos_excedente,120);
 assert.equal(p.resumen[0].minutos_extras_aprobados,60);
 assert.equal(p.resumen[1].revisar,1);
 assert.equal(p.resumen[1].minutos_ordinarios,0);
});
test('rechaza datos incompletos, duplicados, negativos y fuera del sector',()=>{
 assert.throws(()=>resumir({...payload(),count:2},1,rango),/incompleta/);
 assert.throws(()=>resumir(payload([fila,fila]),1,rango),/duplicadas/);
 for (const sector_nombre of ['OPERACIONES','Almacén','ALMACEN']) assert.equal(resumir(payload([{...fila,sector_nombre}]),1,rango).resumen.length,1);
 for (const sector_nombre of ['Reparto','VENTAS',null]) assert.throws(()=>resumir(payload([{...fila,sector_nombre}]),1,rango),/alcance/);
 assert.throws(()=>resumir(payload([{...fila,minutos_excedente:-1}]),1,rango),/minutos/);
});
test('login, filtro de empresa y mes, caché y consultas concurrentes',async()=>{
 const calls=[];
 const cliente=crearCliente(async(url,opts)=>{
   calls.push({url:String(url),opts});
   return String(url).endsWith('/auth/token')?respuesta({access_token:'token',expires_in:3600}):respuesta(payload());
 },cfg);
 const [a,b]=await Promise.all([cliente.consultar('2026-12'),cliente.consultar('2026-12')]);
 assert.deepEqual(a,b); await cliente.consultar('2026-12'); assert.equal(calls.length,2);
 const query=new URL(calls[1].url).searchParams;
 assert.equal(query.get('empresa_id'),'1'); assert.equal(query.get('fecha_hasta'),'2026-12-31');
 assert.equal(calls[1].opts.headers.Authorization,'Bearer token');
 assert.equal(JSON.stringify(a).includes('secreto'),false);
});
test('renueva token ante 401 una sola vez',async()=>{
 let logins=0,consultas=0;
 const cliente=crearCliente(async(url)=>{
   if(String(url).endsWith('/auth/token')) return respuesta({access_token:'token'+(++logins),expires_in:3600});
   consultas++; return consultas===1?respuesta({},401):respuesta(payload());
 },cfg);
 await cliente.consultar('2026-12'); assert.equal(logins,2); assert.equal(consultas,2);
});
test('errores de conexión/configuración no devuelven secretos ni datos falsos',async()=>{
 await assert.rejects(crearCliente(async()=>{throw Error('secreto');},cfg).consultar('2026-12'),/No se pudo conectar/);
 await assert.rejects(crearCliente(async()=>respuesta({},429),cfg).consultar('2026-12'),/HTTP 429/);
 await assert.rejects(crearCliente(async()=>{throw Error('No debe consultar');},()=>({...cfg(),faltantes:['FICHAYA_PASSWORD']})).consultar('2026-12'),/FICHAYA_PASSWORD/);
});
