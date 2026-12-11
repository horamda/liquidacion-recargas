/* global api, main, CFG, $, esc, fecha, money */
async function vFichaya() {
 let datos=null, secuencia=0, timer;
 const horas=(m) => { const minutos=Math.round(m); return `${Math.floor(minutos/60)}:${String(minutos%60).padStart(2,'0')}`; };
 main.innerHTML=`<h2>Horas del personal · Logística</h2>
 <p>Consulta online de Fichaya · Casa Central y Dolores. Horas expresadas como horas:minutos.</p>
 <div class="card row"><label>Mes<input id="fmes" type="month" min="2000-01" max="2100-12" value="${CFG.hoy.slice(0,7)}"></label>
 <label>Sede<select id="fsede"><option value="">Ambas sedes</option></select></label>
 <label>Buscar empleado o legajo<input id="fbuscar" type="search"></label>
 <button id="factualizar">Actualizar</button><label>Actualizar cada minuto<input id="fauto" type="checkbox" checked></label></div>
 <p id="festado" role="status"></p><div id="fresultado"></div>
 <div class="card"><p>Las horas normales y el excedente se calculan en Fichaya según el horario programado y los descansos computables del empleado. Los horarios cortados y nocturnos se resuelven allí.</p>
 <p>Extras detectadas = excedente sobre lo programado. Extras aprobadas incluye aprobadas, liquidadas y compensadas: no son necesariamente horas pendientes de pago y no se suman al excedente. Una jornada «revisar» requiere corregir sus fichajes aunque muestre cero extras. Un turno abierto solo suma pares de entrada/salida completos.</p>
 <p>Primera versión: importe estimado con valor final por hora extra, sin recargos adicionales. Solo incluye estado aprobada y jornadas sin marca revisar. No registra pagos ni cierra liquidaciones. Las tarifas se asignan por empleado y mes y se conservan al actualizar.</p><a href="#horas-manuales">Configurar importes por puesto y mes</a></div>`;
 const raiz=$('#fresultado'), estado=$('#festado'), mes=$('#fmes'), sede=$('#fsede'), buscar=$('#fbuscar'), auto=$('#fauto'), boton=$('#factualizar');
 function dibujar() {
   if (!datos) return;
   const q=buscar.value.trim().toLocaleLowerCase('es');
   const filas=datos.resumen.filter((r) => (!sede.value || String(r.sucursal_id)===sede.value) && `${r.empleado} ${r.legajo || ''}`.toLocaleLowerCase('es').includes(q));
   const suma=(campo) => horas(filas.reduce((s,r) => s+r[campo],0));
   raiz.innerHTML=`<div class="card"><h3>Importes estimados del mes</h3><p>Asigná a cada persona un tipo de puesto. La tarifa es el importe final de una hora extra.</p><p>Total con tarifa asignada: <strong>${money(filas.reduce((s,r) => s+Math.round((r.importe || 0)*100),0)/100)}</strong> · ${filas.filter((r) => r.minutos_a_liquidar>0 && r.importe===null).length} personas con horas sin valorizar.</p><div class="scroll"><table><thead><tr><th>Empleado</th><th>Sede</th><th>Horas a liquidar</th><th>Tarifa del mes</th><th>Importe estimado</th></tr></thead><tbody>${filas.map((r) => `<tr><td>${esc(r.empleado)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.minutos_a_liquidar)}</td><td><select data-ftarifa="${r.empleado_id}"><option value="0">Sin tarifa</option>${datos.tarifas.map((t) => `<option value="${t.id}" ${r.tarifa_id===t.id?'selected':''}>${esc(t.tipo)} · ${money(t.importe)}/h</option>`).join('')}</select></td><td>${r.importe===null?'Sin valorizar':money(r.importe)}</td></tr>`).join('')}</tbody></table></div><p>${datos.tarifas.length?'':'Cargá primero las tarifas del mes en Configurar importes por puesto y mes.'}</p></div>`+
   `<div class="card kpis"><div><span>Personas</span><b class="big">${new Set(filas.map((r) => r.empleado_id)).size}</b></div><div><span>Normales</span><b class="big">${suma('minutos_ordinarios')}</b></div><div><span>Extras detectadas</span><b class="big">${suma('minutos_excedente')}</b></div><div><span>Extras aprobadas*</span><b class="big">${suma('minutos_extras_aprobados')}</b></div></div>
   <div class="card scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Sede</th><th>Trabajadas</th><th>Normales</th><th>Extras detectadas</th><th>Extras aprobadas*</th><th>Estado</th><th>Detalle diario</th></tr></thead><tbody>${filas.map((r) => `<tr><td>${esc(r.legajo)}</td><td>${esc(r.empleado)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.minutos_trabajados)}</td><td>${horas(r.minutos_ordinarios)}</td><td>${horas(r.minutos_excedente)}</td><td>${horas(r.minutos_extras_aprobados)}</td><td>${r.revisar?`<span class="chip err">${r.revisar} a revisar</span>`:''}${r.pendientes?`<span class="chip pend">${r.pendientes} pendientes de aprobación</span>`:''}${!r.revisar&&!r.pendientes?'Sin alertas':''}</td><td><details><summary>Ver días</summary>${datos.dias.filter((d) => d.empleado_id===r.empleado_id && d.sucursal_id===r.sucursal_id).sort((a,b) => a.fecha.localeCompare(b.fecha)).map((d) => `<div class="card"><b>${fecha(d.fecha)}</b><p>Programadas: ${horas(d.minutos_programados)} · Fichadas: ${horas(d.minutos_fichados)} · Trabajadas: ${horas(d.minutos_trabajados)}</p><p>Normales: ${horas(d.minutos_ordinarios)} · Extras detectadas: ${horas(d.minutos_excedente)} · Aprobadas*: ${horas(d.minutos_extras_aprobados)}</p><p>Jornada: ${esc(d.estado_jornada)} · Extras: ${esc(d.estado_horas_extras)}</p><p>${esc(d.observacion)}</p></div>`).join('')}</details></td></tr>`).join('')}</tbody></table>${filas.length?'':'<p>No hay personal para los filtros seleccionados.</p>'}</div>`;
 }
 async function cargar() {
   const n=++secuencia, valor=mes.value; boton.disabled=true;
   estado.textContent='Consultando Fichaya…';
   try {
     const p=await api('/api/fichaya/horas?mes='+encodeURIComponent(valor));
     if (!raiz.isConnected || n!==secuencia) return;
     datos=p;
     const seleccion=sede.value;
     sede.innerHTML='<option value="">Ambas sedes</option>'+[...new Map(p.resumen.map((r) => [r.sucursal_id,r.sucursal])).entries()].map(([id,nombre]) => `<option value="${id}">${esc(nombre)}</option>`).join('');
     sede.value=seleccion; if(sede.selectedIndex<0) sede.value='';
     estado.textContent=`Consulta: ${new Date(p.consultado_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'})} · Cálculo Fichaya: ${p.calculado_at || 'sin fecha'} · Mes ${valor}`;
     dibujar();
   } catch(e) {
     if (!raiz.isConnected || n!==secuencia) return;
     estado.textContent=e.message+(datos?' · Se conservan los últimos datos consultados; no están actualizados.':'');
   } finally { if(n===secuencia) boton.disabled=false; }
 }
 raiz.addEventListener('change', async (event) => {
   const select=event.target.closest('[data-ftarifa]');
   if(!select || !datos) return;
   select.disabled=true;
   try {
     await api('/api/fichaya/tarifa',{method:'PUT',body:{mes:mes.value,empleado_id:Number(select.dataset.ftarifa),tarifa_id:Number(select.value)}});
     await cargar();
   } catch(e) { estado.textContent=e.message; dibujar(); }
 });
 boton.onclick=cargar;
 mes.onchange=() => { datos=null; raiz.innerHTML=''; cargar(); };
 sede.onchange=dibujar; buscar.oninput=dibujar;
 const detener=() => { clearInterval(timer); window.removeEventListener('hashchange',detener); };
 window.addEventListener('hashchange',detener);
 try {
   const cfg=await api('/api/fichaya/estado');
   if(!raiz.isConnected) return;
   if(!cfg.configurado) { estado.textContent='Conexión pendiente. Configurar en el servidor: '+cfg.faltantes.join(', '); boton.disabled=true; return; }
   await cargar();
   if(!raiz.isConnected) return;
   timer=setInterval(() => { if(!raiz.isConnected) detener(); else if(auto.checked && !document.hidden && !boton.disabled) cargar(); },60000);
 } catch(e) { if(raiz.isConnected) estado.textContent=e.message; }
}
