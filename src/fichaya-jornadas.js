const REGLAS_DEFAULT = { semana: 480, sabado: 240, domingo: 0 };

function validarReglas(reglas, mes) {
  const result = {};
  for (const campo of ['semana', 'sabado', 'domingo']) {
    const valor = reglas?.[campo];
    if (campo === 'domingo' && valor === null) { result[campo] = null; continue; }
    if (!Number.isInteger(valor) || valor < 0 || valor > 1440) throw new Error('Los límites deben ser minutos enteros entre 0 y 1440');
    result[campo] = valor;
  }
  result.domingo = 0;
  const fechas = reglas?.no_laborables ?? (mes === '2026-12' ? ['2026-12-07','2026-12-25','2026-12-31'] : []);
  if (!Array.isArray(fechas) || fechas.length > 31) throw new Error('Lista de días no laborables inválida');
  for (const fecha of fechas) {
    const d = new Date(fecha + 'T00:00:00Z');
    if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== fecha || (mes && fecha.slice(0,7)!==mes)) throw new Error('Los días no laborables deben ser fechas válidas del mes seleccionado');
  }
  result.no_laborables = [...new Set(fechas)].sort();
  const excepciones = reglas?.excepciones ?? [];
  if (!Array.isArray(excepciones) || excepciones.length > 31) throw new Error('Excepciones inválidas');
  const vistos = new Set();
  const fechaValida = (f) => {
    const d = new Date(f+'T00:00:00Z');
    return typeof f==='string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===f && (!mes || f.slice(0,7)===mes);
  };
  result.excepciones = excepciones.map((e) => {
    if (!e || !fechaValida(e.fecha) || vistos.has(e.fecha) || !['normal','no_laborable','especial'].includes(e.tipo) || typeof e.motivo!=='string' || e.motivo.length>300) throw new Error('Excepción inválida o duplicada');
    vistos.add(e.fecha);
    if (e.tipo==='especial' && (!Number.isInteger(e.limite) || e.limite<0 || e.limite>1440)) throw new Error('Límite de jornada especial inválido');
    return {fecha:e.fecha,tipo:e.tipo,limite:e.tipo==='especial'?e.limite:null,motivo:e.motivo.trim()};
  });
  result.calendario_fichaya = validarCalendario(reglas?.calendario_fichaya ?? [], mes);
  return result;
}

function validarCalendario(registros, mes, empresa) {
  if (!Array.isArray(registros) || registros.length>10000) throw new Error('Calendario de Fichaya inválido');
  const ids = new Set();
  return registros.map((r) => {
    const d = new Date(r?.fecha+'T00:00:00Z');
    if (!r || !Number.isSafeInteger(r.id) || r.id<=0 || ids.has(r.id) || !/^\d{4}-\d{2}-\d{2}$/.test(r.fecha) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==r.fecha || (mes && r.fecha.slice(0,7)!==mes) || ['empresa_id','sucursal_id','sector_id'].some((k)=>!Number.isSafeInteger(r[k]) || r[k]<0) || (empresa && r.empresa_id!==0 && r.empresa_id!==empresa) || (r.motivo!==null && typeof r.motivo!=='string')) throw new Error('Calendario de Fichaya fuera del alcance solicitado o inválido');
    ids.add(r.id);
    return {id:r.id,fecha:r.fecha,motivo:r.motivo,empresa_id:r.empresa_id,sucursal_id:r.sucursal_id,sector_id:r.sector_id};
  });
}

function reglaDelDia(dia, reglas) {
  const semana = new Date(dia.fecha+'T00:00:00Z').getUTCDay();
  const base = reglas[semana===6?'sabado':'semana'];
  if (semana===0) return {limite:0,no_laborable:true,excepcion_motivo:'Domingo no laborable'};
  const local = (reglas.excepciones || []).find((e)=>e.fecha===dia.fecha);
  if (local) {
    const limite = local.tipo==='no_laborable'?0:local.tipo==='especial'?local.limite:base;
    return {limite,no_laborable:local.tipo==='no_laborable',excepcion_motivo:local.motivo};
  }
  if ((reglas.no_laborables || []).includes(dia.fecha)) return {limite:0,no_laborable:true,excepcion_motivo:'Día no laborable local'};
  const remoto = (reglas.calendario_fichaya || []).filter((r)=>r.fecha===dia.fecha && ['empresa_id','sucursal_id','sector_id'].every((k)=>r[k]===0 || r[k]===dia[k]));
  if (remoto.length) return {limite:0,no_laborable:true,excepcion_motivo:remoto.map((r)=>r.motivo || 'Día no laborable de Fichaya').join(' · ')};
  return {limite:base,no_laborable:false,excepcion_motivo:''};
}

function calcularDia(dia, reglas, hoy = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Argentina/Buenos_Aires'}).format(new Date())) {
  const resultado = { ...dia, trabajados: null, normales: null, extras: null, limite: null, motivo: '' };
  const fecha = new Date(dia.fecha + 'T00:00:00Z');
  if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== dia.fecha) throw new Error('Fecha de jornada inválida');
  if(dia.fuera_periodo) return {...resultado,trabajados:0,normales:0,extras:0,limite:0,fuera_periodo:true,excepcion_motivo:'Fuera de período: inicio '+dia.fecha_inicio};
  Object.assign(resultado, reglaDelDia(dia, reglas));
  if (!Array.isArray(dia.tramos)) return { ...resultado, motivo: 'Fichaya no devolvió el detalle de tramos' };
  if (!dia.tramos.length && !dia.ingreso && !dia.egreso && !(dia.minutos_fichados > 0) && !(dia.minutos_trabajados > 0) && !(dia.cantidad_tramos > 0)) {
    return {...resultado, trabajados:0, normales:0, extras:0, sin_fichadas:true,
      ausente:dia.fecha < hoy && !resultado.no_laborable && resultado.limite > 0};
  }
  if (!dia.tramos.length) return {...resultado, motivo:'Hay fichadas u horas informadas sin detalle de tramos'};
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
  if (!rangos.length || resultado.limite === null) return resultado;
  resultado.normales = Math.min(resultado.trabajados, resultado.limite);
  resultado.extras = Math.max(0, resultado.trabajados - resultado.limite);
  return resultado;
}

function calcularMes(datos, reglas) {
  reglas = validarReglas(reglas, (datos.fecha_desde || datos.dias[0]?.fecha || '').slice(0,7));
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

module.exports = { REGLAS_DEFAULT, validarReglas, calcularDia, calcularMes, validarCalendario, reglaDelDia };
