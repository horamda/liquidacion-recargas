const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const contexto = vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../public/fichaya.js'),'utf8'),contexto);
const matriz = contexto.matrizHorasMensual;
const dia = {empleado_id:1,empleado:'Ana',legajo:10,sucursal_id:1,fecha:'2026-12-01',trabajados:540,motivo:''};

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
