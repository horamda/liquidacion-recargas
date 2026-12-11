/* global api, main, CFG, $, $$, esc, fecha, money, toast, tryRun */
async function vHorasExtras() {
 const empleados = await api('/api/empleados');
 const base = '/api/horas-extras';
 let tarifas = [], informe, solicitud = 0;
 const horas = (m) => `${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')} min`;
 main.innerHTML = `<h2>Horas extras · Logística</h2>
 <p>Lunes a viernes: 8 horas normales. Sábados: 4 horas normales; el excedente es extra. Los cortes no se cuentan. Cada jornada usa la regla de su fecha de ingreso, incluso si termina al día siguiente. Domingos pendientes de definir.</p>
 <div class="card row"><label>Mes de liquidación<input id="hemes" type="month" min="2000-01" max="2100-12" value="${CFG.hoy.slice(0,7)}"></label><label>Sede del informe<select id="hesede"><option value="">Todas</option><option value="1">Casa Central</option><option value="2">Dolores</option></select></label><button id="hever" class="sec">Actualizar</button><span id="heestado"></span></div>
 <details class="card"><summary>Importes por tipo de puesto · mes seleccionado</summary>
 <p>Importe final por cada hora extra, sin multiplicadores adicionales. Los minutos se pagan proporcionalmente. Cambiar un importe recalcula las jornadas del mes abierto.</p>
 <form id="hetf" class="row"><input id="hetid" type="hidden"><label>Tipo de puesto<input id="hetipo" list="hetipos" required maxlength="100" placeholder="Supervisor"><datalist id="hetipos"><option value="Supervisor"><option value="Gerente"><option value="Operario interno"></datalist></label><label>Importe por hora extra<input id="heimporte" type="number" min="0.01" max="999999999" step="0.01" required></label><button>Guardar importe</button><button type="reset" class="sec">Cancelar</button></form><div id="hetabla"></div></details>
 <div class="card"><h3>Carga de jornada</h3><p>Una jornada por empleado y fecha. Para horarios cortados, agregá todos los tramos en la misma jornada. <a href="#empleados">Administrar personal</a>.</p>
 <form id="hejf"><input id="hejid" type="hidden"><div class="row">
 <label>Fecha<input id="hefecha" type="date" required></label>
 <label>Empleado<select id="heempleado" required><option value="">Elegir empleado</option>${empleados.map((e) => `<option value="${e.id}">${esc(e.nombre)}${e.activo ? '' : ' (inactivo)'}</option>`).join('')}</select></label>
 <label>Sede<select id="hejsede"><option value="1">Casa Central</option><option value="2">Dolores</option></select></label>
 <label>Tipo de puesto<select id="hetarifa" required></select></label></div>
 <div id="hetramos"></div><p><button type="button" id="heagregar" class="sec">+ Agregar tramo</button></p>
 <label>Observaciones<input id="heobs" maxlength="2000"></label><p><button id="heguardar">Guardar jornada</button> <button type="button" id="hecancelar" class="sec">Cancelar edición</button></p></form></div>
 <div class="card"><h3>Liquidación mensual</h3><div id="heresumen"></div><p><button id="hecerrar"></button> <button id="hecsv" class="sec">Exportar detalle CSV</button></p><p class="muted">El cierre guarda el resumen y los importes del mes completo, de ambas sedes. No emite recibos ni registra un pago.</p></div>
 <div class="card"><h3>Jornadas del mes</h3><div id="hejornadas"></div></div>`;
 function tramo(t = {}) {
   const div = document.createElement('div'); div.className = 'row hetramo'; div.style.marginTop = '10px';
   div.innerHTML = `<label>Ingreso<input class="heinicio" type="time" required value="${esc(t.inicio || '')}"></label><label>Salida<input class="hefin" type="time" required value="${esc(t.fin || '')}"></label><label>Salida al día siguiente<input class="henoche" type="checkbox" ${t.dia_siguiente ? 'checked' : ''}></label><button type="button" class="sec">Quitar tramo</button>`;
   div.querySelector('button').onclick = () => { if ($$('.hetramo').length > 1) div.remove(); else toast('La jornada necesita al menos un tramo',true); };
   $('#hetramos').appendChild(div);
 }
 function limpiar() {
   $('#hejid').value = ''; $('#heobs').value = ''; $('#hetramos').innerHTML = ''; tramo();
   $('#hefecha').value = $('#hemes').value === CFG.hoy.slice(0,7) ? CFG.hoy : $('#hemes').value+'-01';
   $('#heguardar').textContent = 'Guardar jornada';
 }
 const filas = () => informe.jornadas.filter((j) => !$('#hesede').value || j.sucursal_id === Number($('#hesede').value));
 function dibujar() {
   const js = filas();
   const resumen = informe.resumen.filter((r) => !$('#hesede').value || r.sucursal_id === Number($('#hesede').value));
   $('#heestado').textContent = informe.cerrado ? 'Mes liquidado' : 'Mes abierto';
   $('#heresumen').innerHTML = `<div class="scroll"><table><thead><tr><th>Empleado</th><th>Sede</th><th>Trabajadas</th><th>Extras</th><th>Importe</th></tr></thead><tbody>${resumen.map((r) => `<tr><td>${esc(r.empleado)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.trabajados)}</td><td>${horas(r.extras)}</td><td>${money(r.importe)}</td></tr>`).join('')}</tbody></table></div><p>Total de la vista: <strong>${money(resumen.reduce((s,r) => s+Math.round(r.importe*100),0)/100)}</strong></p>${js.length ? '' : '<p>No hay jornadas para este mes y sede.</p>'}`;
   $('#hecerrar').textContent = informe.cerrado ? 'Reabrir mes' : 'Confirmar liquidación del mes';
   $('#hecerrar').disabled = !informe.jornadas.length;
   $$('#hejf input, #hejf select, #hejf button, #hetf input, #hetf button').forEach((el) => { el.disabled = informe.cerrado; });
   $('#hetabla').innerHTML = `<table><thead><tr><th>Tipo</th><th>Importe por hora extra</th><th></th></tr></thead><tbody>${tarifas.map((t) => `<tr><td>${esc(t.tipo)}</td><td>${money(t.importe)}</td><td>${informe.cerrado ? '' : `<button class="sec" data-hetedit="${t.id}">Editar</button> <button class="peligro" data-hetdel="${t.id}">Eliminar</button>`}</td></tr>`).join('')}</tbody></table>${tarifas.length ? '' : '<p>Cargá los importes del mes para comenzar.</p>'}`;
   $('#hejornadas').innerHTML = `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Empleado / sede</th><th>Tipo</th><th>Tramos</th><th>Normales</th><th>Extras</th><th>Importe</th><th></th></tr></thead><tbody>${js.map((j) => `<tr><td>${fecha(j.fecha)}</td><td>${esc(j.empleado)}<div class="muted">${esc(j.sucursal)}</div></td><td>${esc(j.tipo)}</td><td>${j.tramos.map((t) => `${esc(t.inicio)}–${esc(t.fin)}${t.dia_siguiente ? ' (+1 día)' : ''}`).join('<br>')}<div class="muted">${esc(j.observaciones)}</div></td><td>${horas(j.normales)}</td><td>${horas(j.extras)}</td><td>${money(j.importe)}</td><td>${informe.cerrado ? '' : `<button class="sec" data-hejedit="${j.id}">Editar</button> <button class="peligro" data-hejdel="${j.id}">Eliminar</button>`}</td></tr>`).join('')}</tbody></table></div>`;
   $$('[data-hetedit]').forEach((el) => { el.onclick = () => { const t = tarifas.find((x) => x.id === Number(el.dataset.hetedit)); $('#hetid').value=t.id; $('#hetipo').value=t.tipo; $('#heimporte').value=t.importe; }; });
   $$('[data-hejedit]').forEach((el) => { el.onclick = () => {
     const j = informe.jornadas.find((x) => x.id === Number(el.dataset.hejedit));
     for (const [id,key] of Object.entries({ hejid:'id',hefecha:'fecha',heempleado:'empleado_id',hejsede:'sucursal_id',hetarifa:'tarifa_id',heobs:'observaciones' })) $('#'+id).value=j[key];
     $('#hetramos').innerHTML=''; j.tramos.forEach(tramo); $('#heguardar').textContent='Guardar cambios'; $('#hejf').scrollIntoView({behavior:'smooth'});
   }; });
   for (const [attr,recurso] of [['hetdel','tarifas'],['hejdel','jornadas']]) $$(`[data-${attr}]`).forEach((el) => { el.onclick=tryRun(async () => {
     if (!window.confirm('¿Eliminar este registro?')) return;
     await api(base+'/'+recurso+'/'+el.dataset[attr],{method:'DELETE'}); limpiar(); $('#hetf').reset(); await cargar();
   }); });
 }
 async function cargar() {
   const mes=$('#hemes').value, n=++solicitud;
   $('#hecerrar').disabled=true;
   $('#hecsv').disabled=true;
   $$('#hejf input, #hejf select, #hejf button, #hetf input, #hetf button, #hetabla button, #hejornadas button').forEach((el) => { el.disabled=true; });
   const [p,ts]=await Promise.all([api(base+'?mes='+mes),api(base+'/tarifas?mes='+mes)]);
   if (n!==solicitud || !$('#hemes') || $('#hemes').value!==mes) return;
   informe=p; tarifas=ts;
   $('#hecsv').disabled=false;
   const seleccion=$('#hetarifa').value;
   $('#hetarifa').innerHTML='<option value="">Elegir tipo</option>'+tarifas.map((t) => `<option value="${t.id}">${esc(t.tipo)} · ${money(t.importe)}/h</option>`).join('');
   $('#hetarifa').value=seleccion; dibujar();
 }
 $('#heagregar').onclick=() => { if ($$('.hetramo').length<8) tramo(); else toast('Máximo 8 tramos',true); };
 $('#hecancelar').onclick=limpiar;
 $('#hetf').onsubmit=tryRun(async (e) => {
   e.preventDefault(); const id=$('#hetid').value;
   await api(base+'/tarifas'+(id?'/'+id:''),{method:id?'PUT':'POST',body:{mes:$('#hemes').value,tipo:$('#hetipo').value,importe:$('#heimporte').value}});
   $('#hetf').reset(); await cargar(); toast('Importe guardado');
 });
 $('#hejf').onsubmit=tryRun(async (e) => {
   e.preventDefault(); const id=$('#hejid').value;
   if ($('#hefecha').value.slice(0,7)!==$('#hemes').value) throw new Error('La fecha debe pertenecer al mes seleccionado');
   const body={fecha:$('#hefecha').value,empleado_id:$('#heempleado').value,sucursal_id:$('#hejsede').value,tarifa_id:$('#hetarifa').value,observaciones:$('#heobs').value,tramos:$$('.hetramo').map((el) => ({inicio:$('.heinicio',el).value,fin:$('.hefin',el).value,dia_siguiente:$('.henoche',el).checked}))};
   await api(base+'/jornadas'+(id?'/'+id:''),{method:id?'PUT':'POST',body}); limpiar(); await cargar(); toast('Jornada guardada');
 });
 $('#hemes').onchange=tryRun(async () => { limpiar(); $('#hetf').reset(); await cargar(); });
 $('#hesede').onchange=() => { if (informe) dibujar(); };
 $('#hever').onclick=tryRun(cargar);
 $('#hecerrar').onclick=tryRun(async () => {
   if (!informe || informe.mes!==$('#hemes').value) throw new Error('Actualizá el mes antes de liquidar');
   if (!window.confirm(informe.cerrado ? '¿Reabrir el mes completo para corregirlo?' : `¿Liquidar ${informe.mes} para ambas sedes por ${money(informe.total)}?`)) return;
   $('#hecerrar').disabled=true;
   const botonCierre=$('#hecerrar');
   try { await api(base+(informe.cerrado?'/reabrir':'/cerrar'),{body:{mes:informe.mes}}); await cargar(); } finally { botonCierre.disabled=false; }
 });
 $('#hecsv').onclick=() => {
   const cell=(v) => '"'+String(v ?? '').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
   const rows=[['Fecha','Empleado','Sede','Tipo','Tramos','Minutos normales','Minutos extras','Valor hora','Importe','Observaciones'],...filas().map((j) => [j.fecha,j.empleado,j.sucursal,j.tipo,j.tramos.map((t) => `${t.inicio}-${t.fin}${t.dia_siguiente?' (+1 día)':''}`).join(' / '),j.normales,j.extras,j.valor_hora,j.importe,j.observaciones])];
   const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map((r) => r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
   const a=document.createElement('a'); a.href=url; a.download=`horas-extras-${informe.mes}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
 };
 limpiar(); await cargar();
}
