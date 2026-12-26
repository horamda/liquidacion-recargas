const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const contexto = vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../public/fichaya.js'),'utf8'),contexto);
const matriz = contexto.matrizHorasMensual;
const dia = {empleado_id:1,empleado:'Ana',legajo:10,sucursal_id:1,fecha:'2026-12-01',trabajados:540,motivo:''};

test('marca todos los días anteriores al alta, incluso sin fichadas, sin sumarlos',()=>{
 const m=matriz({fecha_desde:'2026-12-01',calculo:{reglas:{semana:480,sabado:240,domingo:0},dias:[
   {...dia,fecha:'2026-12-14',fecha_inicio:'2026-12-15',fuera_periodo:true},
   {...dia,fecha:'2026-12-15',fecha_inicio:'2026-12-15'},
 ]}});
 assert.equal(m.filas[0].celdas['2026-12-01'].fueraPeriodo,true);
 assert.equal(m.filas[0].celdas['2026-12-14'].diferencia,null);
 assert.equal(m.filas[0].celdas['2026-12-15'].diferencia,60);
 assert.equal(m.filas[0].total,540);
 assert.equal(m.filas[0].pendiente,false);
});

test('domingos y fechas no laborables no muestran diferencia negativa',()=>{
  const datos={fecha_desde:'2026-12-01',calculo:{reglas:{semana:480,sabado:360,domingo:480,no_laborables:['2026-12-07','2026-12-25','2026-12-31']},dias:[
    {...dia,fecha:'2026-12-06',trabajados:0},
    {...dia,fecha:'2026-12-07',trabajados:0},
    {...dia,fecha:'2026-12-25',trabajados:180},
    {...dia,fecha:'2026-12-31',trabajados:0},
    {...dia,fecha:'2026-12-05',trabajados:420},
  ]}};
  const m=matriz(datos),c=m.filas[0].celdas;
  assert.equal(c['2026-12-06'].diferencia,0);
  assert.equal(c['2026-12-07'].diferencia,0);
  assert.equal(c['2026-12-25'].diferencia,180);
  assert.equal(c['2026-12-31'].diferencia,0);
  assert.equal(c['2026-12-05'].diferencia,60);
  assert.equal(m.columnas[6].noLaborable,true);
  assert.equal(m.columnas[5].noLaborable,true);
  assert.equal(m.columnas[4].noLaborable,false);
});

test('diferencia diaria resta una sola vez el límite, no descuenta jornadas parciales y respeta las reglas del mes',()=>{
  const datos={fecha_desde:'2026-12-01',calculo:{reglas:{semana:480,sabado:240,domingo:0},dias:[
    dia,
    {...dia,fecha:'2026-12-02',trabajados:420},
    {...dia,fecha:'2026-12-03',trabajados:480},
    {...dia,fecha:'2026-12-05',trabajados:300},
    {...dia,fecha:'2026-12-06',trabajados:300},
    {...dia,fecha:'2026-12-07',trabajados:300},
    {...dia,fecha:'2026-12-07',sucursal_id:2,trabajados:240},
    {...dia,fecha:'2026-12-08',motivo:'Tramo incompleto'},
  ]}};
  const c=matriz(datos).filas[0].celdas;
  assert.equal(c['2026-12-01'].diferencia,60);
  assert.equal(c['2026-12-02'].diferencia,0);
  assert.equal(c['2026-12-03'].diferencia,0);
  assert.equal(c['2026-12-05'].diferencia,60);
  assert.equal(c['2026-12-06'].diferencia,300);
  assert.equal(c['2026-12-07'].diferencia,60);
  assert.equal(c['2026-12-08'].diferencia,60);
  datos.calculo.reglas.semana=420;
  assert.equal(matriz(datos).filas[0].celdas['2026-12-01'].diferencia,120);
});

test('matriz mensual incluye todos los días, sus nombres y una fila por persona entre sedes',()=>{
  const datos={fecha_desde:'2026-12-01',calculo:{dias:[dia,{...dia,sucursal_id:2,fecha:'2026-12-02',trabajados:300}]}};
  const m=matriz(datos);
  assert.equal(m.columnas.length,31);
  assert.equal(m.columnas[0].nombre,'Martes');
  assert.equal(m.columnas[4].nombre,'Sábado');
  assert.equal(m.columnas[4].finSemana,true);
  assert.equal(m.filas.length,1);
  assert.equal(m.filas[0].total,840);
  assert.equal(matriz(datos,'2').filas[0].total,300);
  assert.equal(matriz(datos,'','10').filas.length,1);
  assert.equal(matriz(datos,'','Pedro').filas.length,0);
});

test('distingue cero, dato ausente y jornada pendiente; febrero bisiesto tiene 29 columnas',()=>{
  const m=matriz({fecha_desde:'2028-02-01',calculo:{dias:[
    {...dia,fecha:'2028-02-01',trabajados:0},
    {...dia,fecha:'2028-02-02',trabajados:null,motivo:'Faltan tramos'},
    {...dia,fecha:'2028-02-03',trabajados:300,motivo:'Tramo incompleto'},
  ]}});
  assert.equal(m.columnas.length,29);
  assert.equal(m.filas[0].celdas['2028-02-01'].conHoras,true);
  assert.equal(m.filas[0].celdas['2028-02-01'].minutos,0);
  assert.equal(m.filas[0].celdas['2028-02-02'].conHoras,false);
  assert.equal(m.filas[0].celdas['2028-02-04'],undefined);
  assert.equal(m.filas[0].pendiente,true);
  assert.equal(m.filas[0].total,300);
});
