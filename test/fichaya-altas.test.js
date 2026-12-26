const test=require('node:test');
const assert=require('node:assert/strict');
const {fechaInicio,prepararImportacion,guardarAltas,aplicarAltas}=require('../src/fichaya-altas');
const {calcularMes,REGLAS_DEFAULT}=require('../src/fichaya-jornadas');
const {calcularImportes}=require('../src/fichaya');
const {pool}=require('../src/db');
const empleados=[{empleado_id:7,legajo:'007',empleado:'Ana'},{empleado_id:8,legajo:'8',empleado:'Ana'}];

test('CSV de Excel con BOM y separadores admite fechas locales e ISO sin confundir homónimos',()=>{
 const a=prepararImportacion('\uFEFFlegajo;fecha_inicio\r\n7;15/12/2026\r\n8;2026-12-20',empleados);
 assert.deepEqual(a.map((e)=>[e.empleado_id,e.fecha_inicio]),[[7,'2026-12-15'],[8,'2026-12-20']]);
 assert.equal(prepararImportacion('legajo,fecha_inicio\n007,2026-12-15',empleados)[0].empleado_id,7);
 for(const csv of ['legajo;fecha_inicio\n7;','legajo;fecha_inicio\n7;31/02/2027','legajo;fecha_inicio\n9;15/12/2026','legajo;fecha_inicio\n7;15/12/2026\n007;16/12/2026']) assert.throws(()=>prepararImportacion(csv,empleados));
 assert.throws(()=>prepararImportacion('legajo;fecha_inicio\n7;15/12/2026',[...empleados,{empleado_id:9,legajo:'7'}]),/ambiguo/);
 assert.equal(fechaInicio(''),null);
 assert.throws(()=>fechaInicio('2026-11-30'));
});

test('antes del alta no hay horas, diferencias, alertas ni importes; fecha inicial inclusiva',()=>{
 const d={puesto:'ANALISTA DE LOGISTICA',empleado_id:7,sucursal_id:1,empleado:'Ana',estado_jornada:'normal',estado_horas_extras:'aprobada',minutos_extras_aprobados:120};
 const dias=['2026-12-14','2026-12-15'].map((fecha)=>({...d,fecha,tramos:[{ingreso:fecha+'T07:00:00',egreso:fecha+'T17:00:00',completo:true,automatico:false}]}));
 const original={fecha_desde:'2026-12-01',dias,resumen:[d]};
 const datos=aplicarAltas(original,[{empleado_id:7,fecha_inicio:'2026-12-15'}]);
 const calc=calcularMes(datos,REGLAS_DEFAULT);
 assert.equal(calc.dias[0].fuera_periodo,true);
 assert.equal(calc.dias[0].trabajados,0);
 assert.equal(calc.dias[0].motivo,'');
 assert.equal(calc.resumen[0].trabajados,600);
 assert.equal(calc.resumen[0].extras,120);
 assert.equal(calcularImportes(datos,[{id:1,importe:1000,tipo:'ANALISTA DE LOGISTICA'}],[{empleado_id:7,tarifa_id:1}]).resumen[0].importe,2000);
 assert.equal(original.dias[0].fuera_periodo,undefined);
 assert.equal(aplicarAltas(original,[]).dias[0].fecha_inicio,'2026-12-01');
});

test('guarda solo personas indicadas y valida el lote completo antes de escribir',async(t)=>{
 const consultas=[];
 t.mock.method(pool,'connect',async()=>({query:async(sql,args)=>{consultas.push({sql,args});return {rows:[]};},release(){}}));
 await assert.rejects(guardarAltas(1,[{empleado_id:7,fecha_inicio:'2026-12-15'},{empleado_id:8,fecha_inicio:'no'}],empleados));
 assert.equal(consultas.length,0);
 await guardarAltas(1,[{empleado_id:7,fecha_inicio:'2026-12-15'},{empleado_id:8,fecha_inicio:''}],empleados);
 assert.equal(consultas[0].sql,'BEGIN');
 assert.equal(consultas[1].args[0],'fichaya-alta-1-7');
 assert.equal(JSON.parse(consultas[1].args[1]).fecha_inicio,'2026-12-15');
 assert.match(consultas[2].sql,/DELETE/);
 assert.equal(consultas.at(-1).sql,'COMMIT');
});
