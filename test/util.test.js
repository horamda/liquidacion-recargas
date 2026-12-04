const test = require('node:test');
const assert = require('node:assert');
const { numeroALetras, periodoSemana, viernesActual, parseFechaPlanilla } = require('../src/util');
const { crearBuscadorTarifas, detalleRecibo } = require('../src/liquidacion');

test('número a letras', () => {
  const casos = {
    333960: 'TRESCIENTOS TREINTA Y TRES MIL NOVECIENTOS SESENTA CON 00/100',
    182161.38: 'CIENTO OCHENTA Y DOS MIL CIENTO SESENTA Y UNO CON 38/100',
    110000: 'CIENTO DIEZ MIL CON 00/100',
    1000: 'MIL CON 00/100',
    21000: 'VEINTIÚN MIL CON 00/100',
    101000: 'CIENTO UN MIL CON 00/100',
    100: 'CIEN CON 00/100',
    1: 'UNO CON 00/100',
    0.5: 'CERO CON 50/100',
    1000000: 'UN MILLÓN CON 00/100',
    2531000.1: 'DOS MILLONES QUINIENTOS TREINTA Y UN MIL CON 10/100',
    12759061.75: 'DOCE MILLONES SETECIENTOS CINCUENTA Y NUEVE MIL SESENTA Y UNO CON 75/100',
    535402.16: 'QUINIENTOS TREINTA Y CINCO MIL CUATROCIENTOS DOS CON 16/100',
  };
  for (const [n, txt] of Object.entries(casos)) assert.strictEqual(numeroALetras(Number(n)), txt, n);
});

test('período sábado → viernes', () => {
  assert.deepStrictEqual(periodoSemana('2026-12-04'), { desde: '2026-11-28', hasta: '2026-12-04' });
  assert.deepStrictEqual(periodoSemana('2027-01-01'), { desde: '2026-12-26', hasta: '2027-01-01' });
  assert.throws(() => periodoSemana('2026-12-03'), /viernes/);
  assert.strictEqual(viernesActual('2026-12-04'), '2026-12-04');
  assert.strictEqual(viernesActual('2026-11-30'), '2026-12-04');
  assert.strictEqual(viernesActual('2026-12-05'), '2026-12-11');
});

test('fechas de la planilla', () => {
  assert.strictEqual(parseFechaPlanilla('4/12/2026'), '2026-12-04');
  assert.strictEqual(parseFechaPlanilla('31/2/2026'), null);
  assert.strictEqual(parseFechaPlanilla(''), null);
});

test('tarifa del mes o la última anterior', () => {
  const buscar = crearBuscadorTarifas([
    { anio: 2026, mes: 12, rol: 'CHOFER', condicion: 'FIJO', importe: 110000 },
    { anio: 2027, mes: 3, rol: 'CHOFER', condicion: 'FIJO', importe: 130000 },
  ]);
  assert.deepStrictEqual(buscar('2026-12-10', 'CHOFER', 'FIJO'), { importe: 110000, anio: 2026, mes: 12, exacta: true });
  assert.strictEqual(buscar('2027-02-10', 'CHOFER', 'FIJO').importe, 110000);
  assert.strictEqual(buscar('2027-02-10', 'CHOFER', 'FIJO').exacta, false);
  assert.strictEqual(buscar('2027-03-01', 'CHOFER', 'FIJO').importe, 130000);
  assert.strictEqual(buscar('2026-11-30', 'CHOFER', 'FIJO'), null);
  assert.strictEqual(buscar('2026-12-10', 'AYUDANTE', 'FIJO'), null);
});

test('detalle del recibo', () => {
  const d = detalleRecibo([
    { fecha: '2026-12-02', rol: 'CHOFER' }, { fecha: '2026-11-28', rol: 'AYUDANTE' }, { fecha: '2026-12-02', rol: 'CHOFER' },
  ]);
  assert.strictEqual(d, 'corresponde a: 28/11 ayud., 02/12 x2 chof. (2 chofer + 1 ayudante)');
});
