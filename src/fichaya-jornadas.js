const REGLAS_DEFAULT = { semana: 480, sabado: 240, domingo: 0 };

function validarReglas(reglas) {
  const result = {};
  for (const campo of ['semana', 'sabado', 'domingo']) {
    const valor = reglas?.[campo];
    if (campo === 'domingo' && valor === null) { result[campo] = null; continue; }
    if (!Number.isInteger(valor) || valor < 0 || valor > 1440) throw new Error('Los límites deben ser minutos enteros entre 0 y 1440');
    result[campo] = valor;
  }
  return result;
}

function calcularDia(dia, reglas) {
  const resultado = { ...dia, trabajados: null, normales: null, extras: null, limite: null, motivo: '' };
  const fecha = new Date(dia.fecha + 'T00:00:00Z');
  if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== dia.fecha) throw new Error('Fecha de jornada inválida');
  const semana = fecha.getUTCDay();
  resultado.limite = reglas[semana === 0 ? 'domingo' : semana === 6 ? 'sabado' : 'semana'];
  if (!Array.isArray(dia.tramos)) return { ...resultado, motivo: 'Fichaya no devolvió el detalle de tramos' };
  const rangos = [];
  const avisos = new Set();
  for (const tramo of dia.tramos) {
    if (!tramo.completo) { avisos.add('Tramo incompleto'); continue; }
    const parsear = (valor) => typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(valor) ? Date.parse(valor + 'Z') : NaN;
    // Las marcas son horas locales de Argentina sin zona: se comparan como horas de reloj.
    const inicio = parsear(tramo.ingreso), fin = parsear(tramo.egreso);
    if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin <= inicio) {
      return { ...resultado, motivo: 'Tramo con fechas inválidas' };
    }
    rangos.push({ inicio, fin });
    if (tramo.automatico) avisos.add('Salida automática');
  }
  rangos.sort((a, b) => a.inicio - b.inicio);
  if (rangos.some((r, i) => i && r.inicio < rangos[i - 1].fin)) return { ...resultado, motivo: 'Tramos superpuestos' };
  resultado.trabajados = Math.round(rangos.reduce((s, r) => s + (r.fin - r.inicio), 0) / 60000);
  if (dia.estado_jornada === 'revisar') avisos.add('Jornada a revisar en Fichaya');
  if (resultado.limite === null) avisos.add('Falta definir el límite del domingo');
  resultado.motivo = [...avisos].join(' · ');
  if (avisos.size) return resultado;
  resultado.normales = Math.min(resultado.trabajados, resultado.limite);
  resultado.extras = Math.max(0, resultado.trabajados - resultado.limite);
  return resultado;
}

function calcularMes(datos, reglas) {
  reglas = validarReglas(reglas);
  const dias = datos.dias.map((d) => calcularDia(d, reglas));
  const grupos = new Map();
  for (const d of dias) {
    const key = `${d.empleado_id}|${d.sucursal_id}`;
    if (!grupos.has(key)) grupos.set(key, { empleado_id: d.empleado_id, sucursal_id: d.sucursal_id,
      empleado: d.empleado, legajo: d.legajo, sucursal: d.sucursal, trabajados: 0, normales: 0, extras: 0, pendientes: 0 });
    const g = grupos.get(key);
    g.trabajados += d.trabajados ?? 0;
    g.normales += d.normales ?? 0;
    g.extras += d.extras ?? 0;
    if (d.motivo) g.pendientes++;
  }
  return { reglas, dias, resumen: [...grupos.values()] };
}

module.exports = { REGLAS_DEFAULT, validarReglas, calcularDia, calcularMes };
