const test = require('node:test');
const assert = require('node:assert/strict');
if (process.env.TEST_DATABASE_URL) {
 const url = new URL(process.env.TEST_DATABASE_URL);
 assert.match(url.pathname, /test/, 'Usar exclusivamente una base de prueba');
 process.env.DATABASE_URL = url.toString();
}
const { calcularJornada, mesValido } = require('../src/horas-extras');
const tramo = (inicio,fin,dia_siguiente=false) => ({inicio,fin,dia_siguiente});

test('jornada corrida: normales, excedente y fracciones exactas', () => {
 assert.deepEqual(calcularJornada('2026-12-07',[tramo('08:00','16:00')]),{trabajados:480,normales:480,extras:0});
 assert.equal(calcularJornada('2026-12-07',[tramo('08:00','17:15')]).extras,75);
 assert.equal(calcularJornada('2026-12-07',[tramo('08:00','12:00')]).extras,0);
});
test('horarios cortados: excluye cortes y suma tramos sin repetir la franquicia', () => {
 assert.deepEqual(calcularJornada('2026-12-07',[tramo('16:00','21:00'),tramo('08:00','12:00')]),{trabajados:540,normales:480,extras:60});
 assert.equal(calcularJornada('2026-12-07',[tramo('08:00','12:00'),tramo('16:00','20:00')]).extras,0);
});
test('sábado: cuatro horas normales, incluso con corte', () => {
 assert.equal(calcularJornada('2026-12-05',[tramo('08:00','12:00')]).extras,0);
 assert.equal(calcularJornada('2026-12-05',[tramo('08:00','10:00'),tramo('14:00','17:30')]).extras,90);
});
test('turno nocturno usa fecha de inicio y exige indicar el día siguiente', () => {
 assert.equal(calcularJornada('2026-12-07',[tramo('20:00','05:30',true)]).extras,90);
 assert.throws(() => calcularJornada('2026-12-07',[tramo('20:00','05:30')]),/posterior/);
});
test('rechaza fechas, meses, solapamientos y horarios inválidos', () => {
 assert.throws(() => calcularJornada('2026-02-30',[tramo('08:00','12:00')]),/Fecha/);
 assert.throws(() => mesValido('2026-13'),/Mes/);
 assert.throws(() => calcularJornada('2026-12-06',[tramo('08:00','12:00')]),/Domingos/);
 assert.throws(() => calcularJornada('2026-12-07',[]),/tramos/);
 assert.throws(() => calcularJornada('2026-12-07',[tramo('08:00','12:00'),tramo('11:00','13:00')]),/superponerse/);
 assert.throws(() => calcularJornada('2026-12-07',[tramo('25:00','12:00')]),/Horario/);
});

test('API: CRUD, cierre mensual y protección contra cambios', {skip: !process.env.TEST_DATABASE_URL}, async () => {
 const url=new URL(process.env.TEST_DATABASE_URL); assert.match(url.pathname,/test/);
 const { pool }=require('../src/db');
 const { migrate }=require('../src/migrate');
 const { app }=require('../src/server');
 let server;
 try {
   await migrate(); await migrate();
   await pool.query("DELETE FROM extras_cierres WHERE mes='2098-12'");
   await pool.query("DELETE FROM extras_jornadas WHERE fecha BETWEEN '2098-12-01' AND '2098-12-31'");
   await pool.query("DELETE FROM extras_tarifas WHERE mes='2098-12'");
   const {rows:[e]}=await pool.query("INSERT INTO empleados(nombre,puesto,activo) VALUES ('TEST EXTRAS','SUPERVISOR DE ALMACEN',true) RETURNING id");
   server=app.listen(0); await new Promise((resolve) => server.once('listening',resolve));
   const call=async (path,method='GET',body,status=200) => {
     const headers={'Content-Type':'application/json'};
     if(process.env.APP_USER && process.env.APP_PASSWORD) headers.Authorization='Basic '+Buffer.from(process.env.APP_USER+':'+process.env.APP_PASSWORD).toString('base64');
     const r=await fetch(`http://127.0.0.1:${server.address().port}/api/horas-extras${path}`,{method,headers,body:body?JSON.stringify(body):undefined});
     const data=await r.json(); assert.equal(r.status,status,JSON.stringify(data)); return data;
   };
   const t=await call('/tarifas','POST',{mes:'2098-12',tipo:'Supervisor',importe:600});
   const b={fecha:'2098-12-01',empleado_id:e.id,sucursal_id:1,tarifa_id:t.id,tramos:[tramo('08:00','12:00'),tramo('16:00','21:00')]};
   const j=await call('/jornadas','POST',b);
   await call('/jornadas','POST',b,409);
   assert.equal((await call('?mes=2098-12')).total,600);
   await call('/tarifas/'+t.id,'PUT',{mes:'2098-12',tipo:'Supervisor',importe:1200});
   const results=await Promise.all([call('/cerrar','POST',{mes:'2098-12'}),call('?mes=2098-12')]);
   assert.equal(results[0].total,1200);
   await call('/jornadas/'+j.id,'DELETE',undefined,400);
   await call('/tarifas/'+t.id,'PUT',{mes:'2098-12',tipo:'Supervisor',importe:800},400);
   assert.equal((await call('?mes=2098-12')).cerrado,true);
   await call('/reabrir','POST',{mes:'2098-12'});
   await call('/jornadas/'+j.id,'DELETE'); await call('/tarifas/'+t.id,'DELETE');
 } finally { if(server) await new Promise((resolve) => server.close(resolve)); await pool.end(); }
});
