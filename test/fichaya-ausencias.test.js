const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {calcularDia,REGLAS_DEFAULT}=require('../src/fichaya-jornadas');
const contexto=vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../public/fichaya.js'),'utf8'),contexto);
const base={empleado_id:1,empleado:'Persona',sucursal_id:1,fecha:'2026-12-01',tramos:[]};
const calcular=d=>calcularDia(d,REGLAS_DEFAULT,'2026-12-26');
test('sin fichadas: ausente rojo en matriz y diferencia cero; media jornada no descuenta',()=>{
 const ausencia=calcular(base);
 assert.equal(ausencia.ausente,true);
 assert.equal(ausencia.extras,0);
 assert.equal(ausencia.normales,0);
 const parcial=calcular({...base,fecha:'2026-12-02',tramos:[{ingreso:'2026-12-02T08:00:00',egreso:'2026-12-02T12:00:00',completo:true}]});
 const m=contexto.matrizHorasMensual({fecha_desde:'2026-12-01',calculo:{reglas:REGLAS_DEFAULT,dias:[ausencia,parcial]}});
 assert.equal(m.filas[0].celdas['2026-12-01'].ausente,true);
 assert.equal(m.filas[0].celdas['2026-12-01'].diferencia,0);
 assert.equal(m.filas[0].celdas['2026-12-02'].diferencia,0);
 assert.equal(m.filas[0].total,240);
});
test('no confunde ausencia con domingo, futuro, antes del alta ni información incompleta',()=>{
 for(const d of [{...base,fecha:'2026-12-06'},{...base,fecha:'2026-12-28'},{...base,fecha:'2026-12-26'},{...base,fuera_periodo:true}]) assert.ok(!calcular(d).ausente);
 assert.ok(!calcularDia(base,{...REGLAS_DEFAULT,no_laborables:[base.fecha]},'2026-12-26').ausente);
 for(const d of [{...base,tramos:undefined},{...base,tramos:[{ingreso:'2026-12-01T08:00:00',completo:false}]},{...base,minutos_trabajados:240}]) {
  const r=calcular(d); assert.ok(!r.ausente); assert.ok(r.motivo);
 }
});
