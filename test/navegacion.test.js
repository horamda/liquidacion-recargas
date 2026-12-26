const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function entorno() {
  let responder;
  const avisos = [];
  const contexto = vm.createContext({
    document: {
      querySelector: () => ({appendChild: (d) => avisos.push(d.textContent)}),
      createElement: () => ({remove() {}}),
    },
    location: {hash:'#recargas'}, window: {}, console: {error() {}},
    setTimeout: () => {},
    fetch: () => new Promise((resolve) => { responder=resolve; }),
  });
  const codigo=fs.readFileSync(require.resolve('../public/app.js'),'utf8').split('// ================= Router =================')[0];
  vm.runInContext(codigo,contexto);
  return {contexto,avisos,responder: (data) => responder({ok:true,json:async()=>data})};
}

test('compara años y el mismo mes sin mezclar períodos y evita porcentaje con base cero',()=>{
 const {contexto}=entorno();
 const meses=Array(24).fill(0);meses[0]=10;meses[11]=5;meses[12]=15;meses[13]=4;meses[23]=3;
 contexto.inf={periodos:Array.from({length:24},(_,i)=>({anio:2025+Math.floor(i/12),mes:i%12+1})),filas:[{empleado_id:1,meses}],totales:{meses}};
 const anual=vm.runInContext('compararRecargas(inf,2025,2026)',contexto);
 assert.equal(anual.total.base,15);assert.equal(anual.total.comparado,22);assert.equal(anual.total.diferencia,7);
 assert.equal(anual.meses[0].porcentaje,50);
 assert.equal(anual.meses[1].porcentaje,null);
 assert.equal(anual.meses[11].diferencia,-2);
 const diciembre=vm.runInContext('compararRecargas(inf,2025,2026,12)',contexto);
 assert.equal(diciembre.filas[0].base,5);assert.equal(diciembre.filas[0].comparado,3);
 assert.equal(diciembre.total.porcentaje,-40);
});

test('la respuesta de otra solapa no toca el DOM ni genera un aviso',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("tryRun(async()=>{await api('/api/recargas'); throw Error('No debe continuar');})()",e.contexto);
  e.contexto.location.hash='#liquidacion';
  e.responder([]);
  await tarea;
  assert.deepEqual(e.avisos,[]);
});

test('descarta respuestas incluso si se sale y se vuelve a la misma solapa',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("api('/api/recargas')",e.contexto);
  vm.runInContext('vistaActual += 2',e.contexto);
  e.responder([]);
  await assert.rejects(tarea,(error)=>error.vistaDescartada===true);
});

test('la consulta de la pantalla vigente sigue devolviendo sus datos',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("api('/api/recargas')",e.contexto);
  e.responder({total:123});
  assert.equal((await tarea).total,123);
});

test('resumen de recargas distingue participaciones de personas entre sucursales',()=>{
  const {contexto}=entorno();
  const items=[
    {empleado_id:1,sucursal_id:1,cant_chofer:2,cant_ayudante:0,importe:200},
    {empleado_id:1,sucursal_id:2,cant_chofer:1,cant_ayudante:0,importe:100},
    {empleado_id:2,sucursal_id:1,cant_chofer:0,cant_ayudante:3,importe:240},
  ];
  contexto.items=items;
  const resumen=vm.runInContext('resumenRecargas(items)',contexto);
  assert.deepEqual(JSON.parse(JSON.stringify(resumen)),{personas:2,recargas:6,chofer:3,ayudante:3,total:540});
  const parcial=vm.runInContext('resumenRecargas(items.slice(0,2))',contexto);
  assert.equal(parcial.personas,1);
  assert.equal(parcial.recargas,3);
  assert.equal(parcial.total,300);
});

test('resumen sin empleados seleccionados devuelve todos los totales en cero',()=>{
  const {contexto}=entorno();
  const resumen=vm.runInContext('resumenRecargas([])',contexto);
  assert.deepEqual(JSON.parse(JSON.stringify(resumen)),{personas:0,recargas:0,chofer:0,ayudante:0,total:0});
});

test('personas a cobrar cuenta una vez a cada empleado con algún importe positivo',()=>{
  const {contexto}=entorno();
  contexto.items=[
    {empleado_id:1,sucursal_id:1,importe:200},
    {empleado_id:'1',sucursal_id:2,importe:100},
    {empleado_id:2,sucursal_id:1,importe:0},
    {empleado_id:3,sucursal_id:1,importe:-50},
    {empleado_id:4,sucursal_id:1,importe:0},
    {empleado_id:4,sucursal_id:2,importe:80},
  ];
  assert.equal(vm.runInContext('personasUnicasACobrar(items)',contexto),2);
  assert.equal(vm.runInContext('personasUnicasACobrar(items.slice(1))',contexto),2);
  assert.equal(vm.runInContext('personasUnicasACobrar(items.slice(2))',contexto),1);
  assert.equal(vm.runInContext('personasUnicasACobrar(items.slice(2,5))',contexto),0);
  assert.equal(vm.runInContext('personasUnicasACobrar([])',contexto),0);
});
