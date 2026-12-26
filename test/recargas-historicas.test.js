const test=require('node:test');
const assert=require('node:assert/strict');
const {pool}=require('../src/db');
const {sincronizar}=require('../src/planilla');
const {calcular}=require('../src/liquidacion');

test('importa desde enero de 2025 pero la liquidación conserva su fecha de inicio',async(t)=>{
 const previa=process.env.SHEET_CSV_FILE;delete process.env.SHEET_CSV_FILE;
 t.after(()=>{if(previa===undefined)delete process.env.SHEET_CSV_FILE;else process.env.SHEET_CSV_FILE=previa;});
 t.mock.method(global,'fetch',async()=>({ok:true,text:async()=> 'FECHA,CHOFER,AYUDANTE1,AYUDANTE2\n31/12/2024,Juan,,\n01/01/2025,Juan,,\n04/12/2026,Juan,,'}));
 const insertadas=[];
 const query=async(sql,args)=>{
   if(sql==='SELECT clave, valor FROM config')return {rows:[{clave:'fecha_inicio',valor:'2026-12-01'},{clave:'sucursal_por_defecto',valor:'1'}]};
   if(sql==='SELECT id FROM sucursales')return {rows:[{id:1}]};
   if(sql.includes('SELECT id, nombre, alias FROM empleados'))return {rows:[{id:1,nombre:'Juan',alias:[]}]};
   if(sql.includes('INSERT INTO recargas(')){insertadas.push(args[2]);return {rows:[{id:insertadas.length,nueva:true}]};}
   if(sql.includes('FROM recargas r WHERE r.fecha'))assert.equal(args[0],'2025-01-01');
   if(sql.includes('WHERE p.liquidacion_id IS NULL'))assert.equal(args[0],'2026-12-01');
   return {rows:[],rowCount:0};
 };
 t.mock.method(pool,'connect',async()=>({query,release(){}}));
 await sincronizar();
 assert.deepEqual(insertadas,['2025-01-01','2026-12-04']);
 await calcular('2026-12-04',{query});
});
