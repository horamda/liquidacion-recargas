const ExcelJS = require('exceljs');
const duracion = m => Number.isFinite(m) ? m / 1440 : null;
async function generarExcel(datos, filtros = {}) {
 const libro = new ExcelJS.Workbook();
 libro.creator = 'Liquidación de recargas';
 libro.created = new Date();
 const q = String(filtros.busqueda || '').trim().toLocaleLowerCase('es');
 const personal = datos.resumen.filter(r => r.habilitado_pago && (!filtros.sucursal || String(r.sucursal_id) === String(filtros.sucursal)) && `${r.empleado} ${r.legajo || ''}`.toLocaleLowerCase('es').includes(q));
 const claves = new Map(personal.map(r => [`${r.empleado_id}|${r.sucursal_id}`,r]));
 const dias = datos.calculo.dias.filter(d => claves.has(`${d.empleado_id}|${d.sucursal_id}`));
 function hoja(nombre, encabezados, filas, tiempos = [], importes = []) {
   const h = libro.addWorksheet(nombre,{views:[{state:'frozen',xSplit:nombre==='Detalle diario'?3:1,ySplit:1}]});
   h.addRow(encabezados); filas.forEach(r => h.addRow(r));
   h.autoFilter = {from:{row:1,column:1},to:{row:Math.max(1,h.rowCount),column:encabezados.length}};
   h.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
   h.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1F3B57'}};
   encabezados.forEach((v,i)=>{h.getColumn(i+1).width=/Empleado|Advertencia|Motivo|Valor|Puesto/.test(v)?35:20;});
   tiempos.forEach(c=>h.getColumn(c).numFmt='[h]:mm');
   importes.forEach(c=>h.getColumn(c).numFmt='#,##0.00');
   return h;
 }
 hoja('Resumen',['Legajo','Empleado','Puesto','Sede','Trabajadas','Extras a liquidar','Valor hora','Importe','Estado tarifa','Días con advertencias'],personal.map(r=>{
   const ds=dias.filter(d=>d.empleado_id===r.empleado_id && d.sucursal_id===r.sucursal_id);
   return [String(r.legajo ?? ''),r.empleado,r.puesto,r.sucursal,duracion(ds.reduce((s,d)=>s+(d.trabajados || 0),0)),duracion(r.minutos_a_liquidar),r.valor_hora===null?null:Number(r.valor_hora),r.importe,r.tarifa_compatible?'Asignada':'Sin tarifa compatible',ds.filter(d=>d.motivo).length];
 }),[5,6],[7,8]);
 const detalle=hoja('Detalle diario',['Legajo','Empleado','Puesto','Sede','Fecha','Día','Estado','Trabajadas','Límite','Extras','Valor hora','Importe diario orientativo','Advertencia','Motivo calendario','Inicio de cómputo'],dias.map(d=>{
   const r=claves.get(`${d.empleado_id}|${d.sucursal_id}`);
   const estado=d.fuera_periodo?'Fuera de período':d.ausente?'Ausente':d.extras===null?'Sin cálculo':d.motivo?'Calculado con advertencia':d.no_laborable?'No laborable':'Calculado';
   return [String(r.legajo ?? ''),r.empleado,r.puesto,r.sucursal,d.fecha,new Intl.DateTimeFormat('es-AR',{weekday:'long',timeZone:'UTC'}).format(new Date(d.fecha+'T12:00:00Z')),estado,duracion(d.trabajados),duracion(d.limite),duracion(d.extras),r.valor_hora===null?null:Number(r.valor_hora),r.tarifa_compatible && d.extras!==null?Math.round(d.extras*Number(r.valor_hora)/60*100)/100:null,d.motivo || '',d.excepcion_motivo || '',d.fecha_inicio || ''];
 }),[8,9,10],[11,12]);
 dias.forEach((d,i)=>{if(d.ausente || d.motivo){const r=detalle.getRow(i+2);r.fill={type:'pattern',pattern:'solid',fgColor:{argb:d.ausente?'FFFDE4E2':'FFFFF4D6'}};if(d.ausente)r.font={color:{argb:'FFA3261B'}};}});
 hoja('Tramos',['Legajo','Empleado','Sede','Fecha','Ingreso','Egreso','Completo','Salida automática'],dias.flatMap(d=>(d.tramos || []).map(t=>{const r=claves.get(`${d.empleado_id}|${d.sucursal_id}`);return [String(r.legajo ?? ''),r.empleado,r.sucursal,d.fecha,t.ingreso || '',t.egreso || '',t.completo?'Sí':'No',t.automatico?'Sí':'No'];})));
 hoja('Criterios',['Concepto','Valor'],[
   ['Mes',datos.fecha_desde.slice(0,7)],['Sede',filtros.sucursal || 'Ambas'],['Búsqueda',q],['Generado',new Date().toISOString()],['Consulta Fichaya',datos.consultado_at || ''],
   ['Reglas guardadas',JSON.stringify(datos.calculo.reglas)],['Personal','Puestos habilitados y excepciones individuales'],
   ['Cálculo','Máximo entre cero y horas de tramos completos menos límite diario. No descuenta ausencias ni jornadas cortas.'],
   ['Advertencias','Se incluyen tramos completos con salida automática o marca revisar. Tramos incompletos no suman. Fechas inválidas o superposición quedan sin cálculo.'],
   ['Importes','El resumen redondea al centavo por empleado y sede sobre el total mensual. Importes diarios orientativos pueden diferir por redondeo. Sin tarifa: importe vacío.'],
   ['Alcance','Cálculo para revisar. No registra un pago ni cierra el mes.']
 ]);
 return libro.xlsx.writeBuffer();
}
module.exports = {generarExcel};
