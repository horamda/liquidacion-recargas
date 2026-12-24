/* global api, main, CFG, $, esc, fecha, money */
function matrizHorasMensual(datos, sucursal = '', busqueda = '') {
 const mes = datos.fecha_desde.slice(0, 7);
 const [anio, numero] = mes.split('-').map(Number);
 const nombres = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
 const columnas = Array.from({length:new Date(Date.UTC(anio,numero,0)).getUTCDate()}, (_,i) => {
   const dia = i+1, semana = new Date(Date.UTC(anio,numero-1,dia)).getUTCDay();
   return {fecha:`${mes}-${String(dia).padStart(2,'0')}`, nombre:nombres[semana], finSemana:semana===0 || semana===6};
 });
 const filas = new Map(), q = busqueda.trim().toLocaleLowerCase('es');
 for (const d of datos.calculo.dias) {
   if (!d.fecha.startsWith(mes+'-') || (sucursal && String(d.sucursal_id)!==String(sucursal))) continue;
   if (!`${d.empleado} ${d.legajo ?? ''}`.toLocaleLowerCase('es').includes(q)) continue;
   const key = String(d.empleado_id);
   if (!filas.has(key)) filas.set(key,{empleado_id:d.empleado_id,empleado:d.empleado,legajo:d.legajo,celdas:{},total:0,pendiente:false});
   const f = filas.get(key);
   const c = f.celdas[d.fecha] || {minutos:0,conHoras:false,avisos:[]};
   if (Number.isFinite(d.trabajados)) { c.minutos+=d.trabajados; c.conHoras=true; f.total+=d.trabajados; }
   if (d.motivo || !Number.isFinite(d.trabajados)) { c.avisos.push(d.motivo || 'Horas no disponibles'); f.pendiente=true; }
   f.celdas[d.fecha]=c;
 }
 for (const f of filas.values()) for (const [fechaDia, c] of Object.entries(f.celdas)) {
   const semana = new Date(fechaDia+'T00:00:00Z').getUTCDay();
   const limite = datos.calculo.reglas?.[semana===0?'domingo':semana===6?'sabado':'semana'];
   c.limite = Number.isFinite(limite) ? limite : null;
   c.diferencia = c.conHoras && !c.avisos.length && c.limite!==null ? c.minutos-c.limite : null;
 }
 return {mes,columnas,filas:[...filas.values()].sort((a,b)=>a.empleado.localeCompare(b.empleado,'es'))};
}

async function vFichaya() {
 let datos=null, secuencia=0, timer;
 const horas=(m) => { const minutos=Math.round(m); return `${Math.floor(minutos/60)}:${String(minutos%60).padStart(2,'0')}`; };
 main.innerHTML=`<h2>Horas del personal · Logística</h2>
 <p>Consulta online de Fichaya · Casa Central y Dolores. Horas expresadas como horas:minutos.</p>
 <div class="card row"><label>Mes<input id="fmes" type="month" min="2000-01" max="2100-12" value="${CFG.hoy.slice(0,7)}"></label>
 <label>Sede<select id="fsede"><option value="">Ambas sedes</option></select></label>
 <label>Buscar empleado o legajo<input id="fbuscar" type="search"></label>
 <button id="factualizar">Actualizar</button><label>Actualizar cada minuto<input id="fauto" type="checkbox" checked></label></div>
 <div class="card"><h3>Reglas de horas extras del mes</h3><p>Sumamos los tramos completos de cada día y calculamos lo que supera el límite. Los días cortos no descuentan extras de otros días. Guardar afecta solo al mes seleccionado.</p>
 <div class="row"><label>Lunes a viernes (horas)<input id="freg-semana" type="number" min="0" max="24" step="0.25" value="8"></label>
 <label>Sábado (horas)<input id="freg-sabado" type="number" min="0" max="24" step="0.25" value="4"></label>
 <label>Domingo (horas)<input id="freg-domingo" type="number" min="0" max="24" step="0.25" value="0"></label>
 <button id="freg-guardar" disabled>Guardar reglas y recalcular</button></div><p>Un límite de 0 cuenta todas las horas como extras.</p><p id="freg-estado" role="status"></p></div>
 <p id="festado" role="status"></p><div id="fresultado"></div>
 <div class="card"><p>El resumen por fichadas suma los tramos completos, sin los descansos entre tramos. Las extras se calculan diariamente con los límites guardados para este mes y luego se suman. Los turnos nocturnos se asignan al día de ingreso. Las jornadas con fichadas incompletas, superpuestas, salidas automáticas o estado revisar quedan pendientes de revisión.</p>
 <p>La información de aprobación e importes estimados de Fichaya se muestra aparte: usa sus horarios programados y sus estados de aprobación.</p>
 <p>Extras detectadas = excedente sobre lo programado. Extras aprobadas incluye aprobadas, liquidadas y compensadas: no son necesariamente horas pendientes de pago y no se suman al excedente. Una jornada «revisar» requiere corregir sus fichajes aunque muestre cero extras. Un turno abierto solo suma pares de entrada/salida completos.</p>
 <p>Primera versión: importe estimado con valor final por hora extra, sin recargos adicionales. Solo incluye estado aprobada y jornadas sin marca revisar. No registra pagos ni cierra liquidaciones. Las tarifas se asignan por empleado y mes y se conservan al actualizar.</p><a href="#horas-manuales">Configurar importes por puesto y mes</a></div>`;
 const raiz=$('#fresultado'), estado=$('#festado'), mes=$('#fmes'), sede=$('#fsede'), buscar=$('#fbuscar'), auto=$('#fauto'), boton=$('#factualizar');
 const reglaEstado=$('#freg-estado'), guardarReglas=$('#freg-guardar');
 const camposReglas=['semana','sabado','domingo'];
 let solicitudReglas=0;
 const llenarReglas=(reglas) => camposReglas.forEach((k) => { $('#freg-'+k).value=reglas[k]===null?'':reglas[k]/60; });
 async function cargarReglas() {
   const actual=++solicitudReglas, periodo=mes.value;
   guardarReglas.disabled=true;
   reglaEstado.textContent='Cargando reglas…';
   try {
     const reglas=await api('/api/fichaya/reglas?mes='+encodeURIComponent(periodo));
     if(!raiz.isConnected || actual!==solicitudReglas) return;
     llenarReglas(reglas); guardarReglas.disabled=false; reglaEstado.textContent='Reglas del mes '+periodo;
   } catch(e) { if(raiz.isConnected && actual===solicitudReglas) reglaEstado.textContent=e.message; }
 }
 function tablaMensual() {
   if(!datos.calculo) return '';
   const matriz=matrizHorasMensual(datos,sede.value,buscar.value);
   const celda=(c) => {
     if(!c) return '<td class="c matriz-sin-datos" title="Sin registro para este día">—</td>';
     const aviso=c.avisos.join(' · ');
     const diferencia=c.diferencia===null?'Pendiente':`${c.diferencia>0?'+':c.diferencia<0?'−':''}${horas(Math.abs(c.diferencia))}`;
     const color=c.diferencia===null?'':c.diferencia>0?'matriz-diferencia-positiva':c.diferencia<0?'matriz-diferencia-negativa':'';
     return `<td class="c ${aviso?'matriz-revisar':''}" title="${esc(aviso || 'Horas trabajadas por tramos completos')}">${c.conHoras?horas(c.minutos):'—'}${aviso?'<span aria-label="Revisar"> *</span>':''}<small class="${color}" title="${c.limite===null?'Límite sin definir':'Trabajadas menos '+horas(c.limite)}">Dif.: ${diferencia}</small></td>`;
   };
   return `<div class="card"><h3>Horas trabajadas por día · ${esc(matriz.mes)}</h3>
     <p class="muted">Horas:minutos. — = sin registro o sin horas disponibles; 0:00 = jornada registrada sin horas. * = revisar el detalle diario; el total suma las horas disponibles.</p>
     <p class="muted">Dif. = horas trabajadas menos el límite configurado del día (por defecto: lunes a viernes 8:00, sábado 4:00 y domingo 0:00). Las diferencias negativas se muestran, pero no descuentan horas extras de otros días.</p>
     ${matriz.filas.length?`<div class="scroll matriz-horas-scroll" role="region" aria-label="Horas trabajadas por empleado y día" tabindex="0"><table class="matriz-horas"><thead><tr><th scope="col" class="matriz-persona">Empleado / legajo</th>
     ${matriz.columnas.map((c)=>`<th scope="col" class="c ${c.finSemana?'matriz-fin-semana':''}"><span>${fecha(c.fecha).slice(0,5)}</span><small>${c.nombre}</small></th>`).join('')}<th scope="col" class="c">Total mes</th></tr></thead>
     <tbody>${matriz.filas.map((f)=>`<tr><th scope="row" class="matriz-persona">${esc(f.empleado)}<small>Legajo: ${esc(f.legajo ?? '—')}</small></th>${matriz.columnas.map((c)=>celda(f.celdas[c.fecha])).join('')}<td class="c"><b>${horas(f.total)}${f.pendiente?' *':''}</b></td></tr>`).join('')}</tbody>
     </table></div>`:'<p>No hay empleados para los filtros seleccionados.</p>'}</div>`;
 }
 function tablaCalculo() {
   if(!datos.calculo) return '';
   const q=buscar.value.trim().toLocaleLowerCase('es');
   const filas=datos.calculo.resumen.filter((r) => (!sede.value || String(r.sucursal_id)===sede.value) && `${r.empleado} ${r.legajo || ''}`.toLocaleLowerCase('es').includes(q));
   const mostrar=(n) => n===null?'Pendiente':horas(n);
   const marca=(s) => s?esc(s.replace('T',' ')):'—';
   const total=(k) => horas(filas.reduce((s,r) => s+r[k],0));
   return `<div class="card"><h3>Horas por fichadas y extras calculadas del mes</h3>
   <p>Límites aplicados: lunes a viernes ${mostrar(datos.calculo.reglas.semana)} · sábado ${mostrar(datos.calculo.reglas.sabado)} · domingo ${mostrar(datos.calculo.reglas.domingo)}.</p>
   <p>Trabajadas: <b>${total('trabajados')}</b> · Normales calculadas: <b>${total('normales')}</b> · Extras calculadas: <b>${total('extras')}</b></p>
   <p>Las extras se calculan con las reglas guardadas del mes, independientemente de la aprobación en Fichaya. Los días pendientes de revisión no suman normales ni extras; sus tramos completos sí se muestran en trabajadas. Este cálculo no genera pagos.</p>
   <div class="scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Sede</th><th>Trabajadas</th><th>Normales</th><th>Extras calculadas</th><th>Días pendientes</th><th>Detalle diario y tramos</th></tr></thead><tbody>
   ${filas.map((r) => `<tr><td>${esc(r.legajo)}</td><td>${esc(r.empleado)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.trabajados)}</td><td>${horas(r.normales)}</td><td><b>${horas(r.extras)}</b></td><td>${r.pendientes}</td><td><details><summary>Ver días</summary>
   ${datos.calculo.dias.filter((d) => d.empleado_id===r.empleado_id && d.sucursal_id===r.sucursal_id).sort((a,b) => a.fecha.localeCompare(b.fecha)).map((d) => `<div class="card"><b>${fecha(d.fecha)}</b>
   <p>Trabajadas: ${mostrar(d.trabajados)} · Límite: ${mostrar(d.limite)} · Normales: ${mostrar(d.normales)} · Extras: ${mostrar(d.extras)}</p>
   ${d.motivo?`<p class="avisos">${esc(d.motivo)}</p>`:''}
   ${(d.tramos || []).map((t) => `<p>${marca(t.ingreso)} → ${marca(t.egreso)}${!t.completo?' · Incompleto':''}${t.automatico?' · Salida automática':''}</p>`).join('')}
   <p>${esc(d.observacion)}</p></div>`).join('')}</details></td></tr>`).join('')}
   </tbody></table></div>${filas.length?'':'<p>No hay personal para estos filtros.</p>'}</div>`;
 }
 function dibujar() {
   if (!datos) return;
   const q=buscar.value.trim().toLocaleLowerCase('es');
   const filas=datos.resumen.filter((r) => (!sede.value || String(r.sucursal_id)===sede.value) && `${r.empleado} ${r.legajo || ''}`.toLocaleLowerCase('es').includes(q));
   const suma=(campo) => horas(filas.reduce((s,r) => s+r[campo],0));
   raiz.innerHTML=tablaMensual()+tablaCalculo()+`<div class="card"><h3>Importes estimados de extras aprobadas en Fichaya</h3><p>Asigná a cada persona un tipo de puesto. La tarifa es el importe final de una hora extra.</p><p>Total con tarifa asignada: <strong>${money(filas.reduce((s,r) => s+Math.round((r.importe || 0)*100),0)/100)}</strong> · ${filas.filter((r) => r.minutos_a_liquidar>0 && r.importe===null).length} personas con horas sin valorizar.</p><div class="scroll"><table><thead><tr><th>Empleado</th><th>Sede</th><th>Horas a liquidar</th><th>Tarifa del mes</th><th>Importe estimado</th></tr></thead><tbody>${filas.map((r) => `<tr><td>${esc(r.empleado)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.minutos_a_liquidar)}</td><td><select data-ftarifa="${r.empleado_id}"><option value="0">Sin tarifa</option>${datos.tarifas.map((t) => `<option value="${t.id}" ${r.tarifa_id===t.id?'selected':''}>${esc(t.tipo)} · ${money(t.importe)}/h</option>`).join('')}</select></td><td>${r.importe===null?'Sin valorizar':money(r.importe)}</td></tr>`).join('')}</tbody></table></div><p>${datos.tarifas.length?'':'Cargá primero las tarifas del mes en Configurar importes por puesto y mes.'}</p></div>`+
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
 guardarReglas.onclick=async () => {
   const periodo=mes.value;
   guardarReglas.disabled=true;
   try {
     const reglas={};
     for(const k of camposReglas) {
       const valor=$('#freg-'+k).value;
       const minutos=Number(valor)*60;
       if(valor==='' || !Number.isInteger(minutos) || minutos<0 || minutos>1440) throw new Error('Ingresá límites válidos entre 0 y 24 horas');
       reglas[k]=minutos;
     }
     await api('/api/fichaya/reglas',{method:'PUT',body:{mes:periodo,reglas}});
     if(!raiz.isConnected || mes.value!==periodo) return;
     reglaEstado.textContent='Reglas guardadas para '+periodo;
     await cargar();
   } catch(e) { if(raiz.isConnected && mes.value===periodo) reglaEstado.textContent=e.message; }
   finally { if(raiz.isConnected && mes.value===periodo) guardarReglas.disabled=false; }
 };
 mes.onchange=() => { datos=null; raiz.innerHTML=''; cargarReglas(); cargar(); };
 sede.onchange=dibujar; buscar.oninput=dibujar;
 const detener=() => { clearInterval(timer); window.removeEventListener('hashchange',detener); };
 window.addEventListener('hashchange',detener);
 try {
   await cargarReglas();
   const cfg=await api('/api/fichaya/estado');
   if(!raiz.isConnected) return;
   if(!cfg.configurado) { estado.textContent='Conexión pendiente. Configurar en el servidor: '+cfg.faltantes.join(', '); boton.disabled=true; return; }
   await cargar();
   if(!raiz.isConnected) return;
   timer=setInterval(() => { if(!raiz.isConnected) detener(); else if(auto.checked && !document.hidden && !boton.disabled) cargar(); },60000);
 } catch(e) { if(raiz.isConnected) estado.textContent=e.message; }
}
