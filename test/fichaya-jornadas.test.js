const test = require('node:test');
const assert = require('node:assert/strict');
const { REGLAS_DEFAULT, validarReglas, calcularDia, calcularMes } = require('../src/fichaya-jornadas');
const tramo = (fecha, inicio, fin, extra={}) => ({ ingreso: `${fecha}T${inicio}:00`, egreso: `${fecha}T${fin}:00`, completo: true, automatico: false, ...extra });
const dia = (fecha, tramos) => ({ fecha, tramos, estado_jornada: 'normal', empleado_id: 1, sucursal_id: 1 });

test('suma tramos y excluye el descanso; no descuenta jornadas cortas del total de extras', () => {
  const a = dia('2026-12-21', [tramo('2026-12-21','07:00','12:00'),tramo('2026-12-21','14:00','18:00')]);
  const b = dia('2026-12-22', [tramo('2026-12-22','07:00','12:00')]);
  const r = calcularDia(a, REGLAS_DEFAULT);
  assert.equal(r.trabajados, 540);
  assert.equal(r.normales, 480);
  assert.equal(r.extras, 60);
  const mes = calcularMes({dias: [a,b]}, REGLAS_DEFAULT);
  assert.equal(mes.resumen[0].trabajados, 840);
  assert.equal(mes.resumen[0].extras, 60);
  assert.equal(calcularDia(a, {...REGLAS_DEFAULT, semana: 420}).extras, 120);
});

test('sábado cuatro horas, domingo todo extra y nocturno asignado al día de ingreso', () => {
  const sab = dia('2026-12-26',[tramo('2026-12-26','08:00','14:00')]);
  const dom = dia('2026-12-27',[tramo('2026-12-27','08:00','14:00')]);
  assert.equal(calcularDia(sab,REGLAS_DEFAULT).extras,120);
  assert.equal(calcularDia(dom,REGLAS_DEFAULT).extras,360);
  const noche = dia('2026-12-26',[tramo('2026-12-26','22:00','23:00',{egreso:'2026-12-27T07:00:00'})]);
  assert.equal(calcularDia(noche,REGLAS_DEFAULT).trabajados,540);
  assert.equal(calcularDia(noche,REGLAS_DEFAULT).extras,300);
});

test('marca datos ausentes, tramos incompletos, superpuestos y cierres automáticos para revisar', () => {
  const fecha='2026-12-21';
  const completo=tramo(fecha,'07:00','12:00');
  assert.equal(calcularDia(dia(fecha,undefined),REGLAS_DEFAULT).extras,null);
  const parcial=calcularDia(dia(fecha,[completo,{ingreso:fecha+'T14:00:00',egreso:null,completo:false}]),REGLAS_DEFAULT);
  assert.equal(parcial.trabajados,300);
  assert.equal(parcial.extras,null);
  assert.equal(calcularDia(dia(fecha,[completo,tramo(fecha,'11:00','18:00')]),REGLAS_DEFAULT).trabajados,null);
  assert.equal(calcularDia(dia(fecha,[{...completo,automatico:true}]),REGLAS_DEFAULT).extras,null);
  assert.equal(calcularDia({...dia(fecha,[completo]),estado_jornada:'revisar'},REGLAS_DEFAULT).extras,null);
  assert.equal(calcularDia(dia(fecha,[]),REGLAS_DEFAULT).extras,0);
});

test('valida reglas y conserva separados empleados y sucursales', () => {
  for (const valor of [-1,1441,NaN,'480',0.5]) assert.throws(()=>validarReglas({...REGLAS_DEFAULT,semana:valor}),/límites/);
  const fecha='2026-12-21', d=dia(fecha,[tramo(fecha,'07:00','17:00')]);
  const mes=calcularMes({dias:[d,{...d,empleado_id:2},{...d,empleado_id:3,sucursal_id:2}]},REGLAS_DEFAULT);
  assert.equal(mes.resumen.length,3);
  assert.deepEqual(mes.resumen.map((r)=>r.extras),[120,120,120]);
});
