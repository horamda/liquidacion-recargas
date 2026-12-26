const test = require('node:test');
const assert = require('node:assert/strict');
const {categoria, evaluar, vincular} = require('../src/extras-elegibilidad');
const {calcularImportes} = require('../src/fichaya');
const {informe, registrar} = require('../src/horas-extras');
const {pool} = require('../src/db');

test('jefe de almacén habilitado con tarifa propia, distinta de supervisor', () => {
 const persona = {puesto:'Jefe de almacén'};
 assert.equal(evaluar(persona,{tipo:'JEFE DE ALMACEN'}).tarifa_compatible,true);
 assert.equal(evaluar(persona,{tipo:'SUPERVISOR DE ALMACEN'}).tarifa_compatible,false);
 assert.equal(evaluar(persona).habilitado_pago,true);
});

test('gerente y variantes usan tarifa de gerente sin excepción', () => {
 for (const puesto of ['Gerente','GERENTE OPERACIONES','GERENTE DE OPERACIONES']) {
   assert.equal(evaluar({puesto},{tipo:'GERENTE'}).tarifa_compatible,true);
 }
});

test('excepción individual exige tarifa del puesto y se puede revocar', () => {
 const persona={puesto:'MANTENIMIENTO',extras_autorizado:true};
 assert.equal(evaluar(persona,{tipo:'Mantenimiento'}).tarifa_compatible,true);
 assert.equal(evaluar(persona,{tipo:'GERENTE'}).tarifa_compatible,false);
 assert.equal(evaluar({...persona,extras_autorizado:false},{tipo:'MANTENIMIENTO'}).habilitado_pago,false);
 assert.equal(evaluar({...persona,extras_autorizado:'true'},{tipo:'MANTENIMIENTO'}).habilitado_pago,false);
 const datos={resumen:[{empleado_id:1,sucursal_id:1,legajo:'007'}],dias:[{empleado_id:1,sucursal_id:1,fecha:'2026-12-01',tramos:[{ingreso:'2026-12-01T08:00:00',egreso:'2026-12-01T17:00:00',completo:true}],estado_horas_extras:'aprobada',estado_jornada:'normal',minutos_extras_aprobados:60}]};
 const empleados=[{legajo:7,...persona}], tarifas=[{id:3,tipo:'MANTENIMIENTO',importe:1200}], asignaciones=[{empleado_id:1,tarifa_id:3}];
 assert.equal(calcularImportes(vincular(datos,empleados),tarifas,asignaciones).resumen[0].importe,1200);
 empleados[0].extras_autorizado=false;
 assert.equal(calcularImportes(vincular(datos,empleados),tarifas,asignaciones).resumen[0].importe,0);
 empleados[0].extras_autorizado=true;
 assert.equal(vincular(datos,[...empleados,...empleados]).resumen[0].extras_autorizado,false);
});

test('puestos habilitados; operario y supervisor genéricos requieren Almacén', () => {
 for (const puesto of ['OPERARIO INTERNO (PICKEROS)','OPERARIO INTERNO','SUPERVISOR/A']) {
   assert.ok(categoria(puesto,' almacén '));
   assert.equal(categoria(puesto,'OPERACIONES'),null);
   assert.equal(categoria(puesto),null);
 }
 for (const puesto of ['Operario de almacén','Analista de logística','Supervisor de almacén']) assert.ok(categoria(puesto));
 for (const puesto of ['CHOFER','AYUDANTE','SUPERVISOR DE ENTREGAS','JEFE DE OPERACIONES','MANTENIMIENTO','',null]) assert.equal(categoria(puesto,'ALMACEN'),null);
 assert.equal(evaluar({puesto:'ANALISTA DE LOGISTICA'},{tipo:'SUPERVISOR DE ALMACEN'}).tarifa_compatible,false);
});

test('vincula por legajo único, nunca por nombre ni ID externo', () => {
 const datos={resumen:[{empleado_id:99,legajo:'007',empleado:'Ana',sector_nombre:'Almacén'}]};
 const personal=[{id:2,legajo:7,puesto:'OPERARIO INTERNO (PICKEROS)'}];
 assert.equal(vincular(datos,personal).resumen[0].puesto,personal[0].puesto);
 assert.equal(vincular(datos,[...personal,...personal]).resumen[0].puesto,null);
 assert.equal(vincular({resumen:[...datos.resumen,{...datos.resumen[0],empleado_id:100}]},personal).resumen[0].puesto,null);
 assert.equal(vincular(datos,[{id:99,legajo:8,puesto:'ANALISTA DE LOGISTICA'}]).resumen[0].puesto,null);
 assert.equal(datos.resumen[0].puesto,undefined);
});

test('asignaciones viejas no pagan a excluidos y tarifa ajena no valoriza; conserva horas', () => {
 const datos={resumen:[{empleado_id:1,sucursal_id:1,puesto:'CHOFER',minutos_excedente:60}],dias:[{empleado_id:1,sucursal_id:1,fecha:'2026-12-01',tramos:[{ingreso:'2026-12-01T08:00:00',egreso:'2026-12-01T17:00:00',completo:true}],estado_horas_extras:'aprobada',estado_jornada:'normal',minutos_extras_aprobados:60}]};
 const tarifas=[{id:1,tipo:'ANALISTA DE LOGISTICA',importe:1000}];
 const asignaciones=[{empleado_id:1,tarifa_id:1}];
 let r=calcularImportes(datos,tarifas,asignaciones).resumen[0];
 assert.equal(r.importe,0); assert.equal(r.minutos_a_liquidar,0); assert.equal(r.minutos_excedente,60);
 datos.resumen[0].puesto='SUPERVISOR DE ALMACEN';
 r=calcularImportes(datos,tarifas,asignaciones).resumen[0];
 assert.equal(r.importe,null); assert.equal(r.minutos_a_liquidar,60);
 datos.resumen[0].puesto='ANALISTA DE LOGISTICA';
 r=calcularImportes(datos,tarifas,asignaciones).resumen[0];
 assert.equal(r.importe,1000); assert.deepEqual(r.tarifas_permitidas,[1]);
});

test('informe abierto recalcula elegibilidad; cierre histórico conserva snapshot', async () => {
 const row={empleado_id:1,sucursal_id:1,fecha:'2026-12-01',tramos:[{inicio:'08:00',fin:'17:00'}],puesto:'CHOFER',tipo:'ANALISTA DE LOGISTICA',valor_hora:1000};
 const c={query:async(sql)=>({rows:sql.includes('extras_cierres')?[]:[row]})};
 const p=await informe('2026-12',c);
 assert.equal(p.total,0); assert.equal(p.jornadas.length,0);
 const cerrado=await informe('2026-12',{query:async()=>({rows:[{detalle:{total:1000},creado:'antes'}]})});
 assert.equal(cerrado.total,1000); assert.equal(cerrado.cerrado,true);
});

test('API manual bloquea alta y edición de excluidos o tarifas ajenas', async(t) => {
 const rutas={};
 registrar(Object.fromEntries(['get','post','put','delete'].map(m=>[m,(p,f)=>rutas[m+' '+p]=f])),f=>f);
 let puesto='CHOFER'; const consultas=[];
 t.mock.method(pool,'connect',async()=>({release(){},query:async(sql)=>{
   consultas.push(sql);
   if(sql.includes('FROM extras_cierres')) return {rows:[],rowCount:0};
   if(sql.includes('FROM extras_tarifas')) return {rows:[{tipo:'ANALISTA DE LOGISTICA'}]};
   if(sql.includes('FROM empleados')) return {rows:[{puesto}]};
   return {rows:[],rowCount:1};
 }}));
 const req={params:{id:1},body:{fecha:'2026-12-01',empleado_id:1,sucursal_id:1,tarifa_id:1,tramos:[{inicio:'08:00',fin:'17:00'}]}};
 for(const method of ['post','put']) {
   const ruta=method+' /api/horas-extras/jornadas'+(method==='put'?'/:id':'');
   await assert.rejects(rutas[ruta](req,{json:x=>x}),/no habilitado/);
 }
 puesto='SUPERVISOR DE ALMACEN';
 await assert.rejects(rutas['post /api/horas-extras/jornadas'](req,{json:x=>x}),/compatible/);
 assert.equal(consultas.some(sql=>/^(INSERT|UPDATE)/.test(sql)),false);
});
