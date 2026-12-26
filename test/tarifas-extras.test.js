const test=require('node:test');
const assert=require('node:assert/strict');
const {registrar}=require('../src/horas-extras');
const {pool}=require('../src/db');

function rutas() {
 const handlers={};
 const app=Object.fromEntries(['get','post','put','delete'].map((m)=>[m,(ruta,fn)=>{handlers[m+' '+ruta]=fn;}]));
 registrar(app,(fn)=>fn);
 return handlers;
}

test('no elimina tarifas asignadas a empleados ni modifica meses cerrados',async(t)=>{
 const handlers=rutas();
 let cerrado=false,usada=true;
 const consultas=[];
 t.mock.method(pool,'connect',async()=>({release(){},query:async(sql)=>{
   consultas.push(sql);
   if(sql.includes('FROM extras_tarifas WHERE id='))return {rows:[{id:1,mes:'2026-12'}]};
   if(sql.includes('FROM extras_cierres'))return {rows:[],rowCount:cerrado?1:0};
   if(sql.includes('SELECT EXISTS'))return {rows:[{usada}]};
   return {rows:[],rowCount:1};
 }}));
 const quitar=()=>handlers['delete /api/horas-extras/tarifas/:id']({params:{id:'1'}},{json:(x)=>x});
 await assert.rejects(quitar(),/está en uso/);
 assert.equal(consultas.some((s)=>s.startsWith('DELETE')),false);
 assert.equal(consultas.at(-1),'ROLLBACK');
 usada=false;cerrado=true;
 await assert.rejects(quitar(),/liquidado/);
 assert.equal(consultas.some((s)=>s.startsWith('DELETE')),false);
 cerrado=false;
 await quitar();
 assert.equal(consultas.some((s)=>s.startsWith('DELETE')),true);
 assert.equal(consultas.at(-1),'COMMIT');
});

test('alta y edición normalizan puesto; rechaza importes inválidos y edición de otro mes',async(t)=>{
 const handlers=rutas(), escrituras=[];
 t.mock.method(pool,'connect',async()=>({release(){},query:async(sql,args)=>{
   if(sql.includes('FROM extras_cierres'))return {rows:[],rowCount:0};
   if(sql.includes('FROM extras_tarifas WHERE id='))return {rows:[{id:1,mes:'2026-12'}]};
   if(sql.startsWith('INSERT') || sql.startsWith('UPDATE')) {escrituras.push({sql,args});return {rows:[{id:1}]};}
   return {rows:[]};
 }}));
 const res={json:(x)=>x};
 await handlers['post /api/horas-extras/tarifas']({body:{mes:'2026-12',tipo:'  operario   interno ',importe:'1500.50'}},res);
 assert.deepEqual(escrituras[0].args,['2026-12','OPERARIO INTERNO',1500.5]);
 await handlers['put /api/horas-extras/tarifas/:id']({params:{id:'1'},body:{mes:'2026-12',tipo:'Chofer',importe:2000}},res);
 assert.deepEqual(escrituras[1].args,['1','CHOFER',2000]);
 for(const importe of [0,-1,'no',Infinity]) await assert.rejects(handlers['post /api/horas-extras/tarifas']({body:{mes:'2026-12',tipo:'Chofer',importe}},res),/Importe/);
 await assert.rejects(handlers['put /api/horas-extras/tarifas/:id']({params:{id:'1'},body:{mes:'2027-01',tipo:'Chofer',importe:2000}},res),/ese mes/);
 assert.equal(escrituras.length,2);
});
