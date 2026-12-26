/* global api, main, CFG, $, esc, fecha, money */
function iniciarAltasFichaya(mes, recalcular) {
 const raiz=$('#faltas-tabla'), aviso=$('#faltas-estado'), cargar=$('#faltas-cargar'), guardar=$('#faltas-guardar'), archivo=$('#faltas-archivo'), revisar=$('#faltas-revisar'), aplicar=$('#faltas-aplicar'), preview=$('#faltas-preview');
 let empleados=[], borrador=[], periodo='', version=0;
 function reset() {version++;empleados=[];borrador=[];periodo='';raiz.innerHTML='';preview.innerHTML='';aviso.textContent='';archivo.value='';guardar.disabled=true;aplicar.disabled=true;cargar.disabled=false;revisar.disabled=false;}
 cargar.onclick=async()=>{
   const actual=++version, valor=mes.value; cargar.disabled=true;guardar.disabled=true;aviso.textContent='Cargando personal…';
   borrador=[];preview.innerHTML='';aplicar.disabled=true;
   try {
     const r=await api('/api/fichaya/altas?mes='+encodeURIComponent(valor));
     if(!raiz.isConnected || actual!==version) return;
     empleados=r.empleados;periodo=valor;
     raiz.innerHTML=`<div class="scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Inicio de cómputo</th></tr></thead><tbody>${empleados.map((e)=>`<tr><td>${esc(e.legajo ?? '')}</td><td>${esc(e.empleado)}</td><td><input type="date" min="2026-12-01" max="2100-12-31" data-alta-id="${e.empleado_id}" value="${esc(e.fecha_inicio)}" aria-label="Inicio de ${esc(e.empleado)}"></td></tr>`).join('')}</tbody></table></div>`;
     guardar.disabled=!empleados.length;aviso.textContent=empleados.length?'Editá las fechas y guardá los cambios.':'No hay personal disponible en Fichaya para ese mes.';
   } catch(e) {if(raiz.isConnected && actual===version) aviso.textContent=e.message;}
   finally {if(actual===version)cargar.disabled=false;}
 };
 async function guardarItems(items) {
   const actual=version, valor=mes.value;
   guardar.disabled=true;aplicar.disabled=true;cargar.disabled=true;revisar.disabled=true;
   try {
     const r=await api('/api/fichaya/altas',{method:'PUT',body:{mes:valor,items}});
     if(!raiz.isConnected || actual!==version) return;
     await cargar.onclick();
     aviso.textContent=`Se guardaron ${r.actualizados} fechas. Las fechas se aplican también a los demás meses.`;
     await recalcular();
   } catch(e) {if(raiz.isConnected && actual===version) aviso.textContent=e.message;}
   finally {if(raiz.isConnected && mes.value===valor) {guardar.disabled=!empleados.length;cargar.disabled=false;revisar.disabled=false;aplicar.disabled=!borrador.length;}}
 }
 guardar.onclick=async()=>{
   if(periodo!==mes.value) return;
   const items=[...raiz.querySelectorAll('[data-alta-id]')].map((i)=>({empleado_id:Number(i.dataset.altaId),fecha_inicio:i.value})).filter((i)=>i.fecha_inicio!==empleados.find((e)=>e.empleado_id===i.empleado_id)?.fecha_inicio);
   if(!items.length) {aviso.textContent='No hay fechas modificadas.';return;}
   await guardarItems(items);
 };
 archivo.onchange=()=>{version++;borrador=[];preview.innerHTML='';aplicar.disabled=true;revisar.disabled=false;cargar.disabled=false;};
 revisar.onclick=async()=>{
   const actual=++version, valor=mes.value, file=archivo.files?.[0];
   borrador=[];preview.innerHTML='';aplicar.disabled=true;
   if(!file) {aviso.textContent='Seleccioná un archivo CSV.';return;}
   if(file.size>512000) {aviso.textContent='El archivo supera 512 KB.';return;}
   revisar.disabled=true;aviso.textContent='Validando archivo…';
   try {
     const csv=await file.text();
     const r=await api('/api/fichaya/altas/preview',{body:{mes:valor,csv}});
     if(!raiz.isConnected || actual!==version) return;
     borrador=r.items;periodo=valor;
     preview.innerHTML=`<h3>Vista previa de importación</h3><div class="scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Nuevo inicio</th></tr></thead><tbody>${borrador.map((e)=>`<tr><td>${esc(e.legajo)}</td><td>${esc(e.empleado)}</td><td>${fecha(e.fecha_inicio)}</td></tr>`).join('')}</tbody></table></div>`;
     aplicar.disabled=!borrador.length;aviso.textContent='Revisá las fechas. Solo se actualizarán las personas incluidas en el archivo.';
   } catch(e) {if(raiz.isConnected && actual===version) aviso.textContent=e.message;}
   finally {if(actual===version)revisar.disabled=false;}
 };
 aplicar.onclick=async()=>{if(periodo===mes.value && borrador.length) await guardarItems(borrador.map((e)=>({empleado_id:e.empleado_id,fecha_inicio:e.fecha_inicio})));};
 return {reset};
}

function matrizHorasMensual(datos, sucursal = '', busqueda = '') {
 const mes = datos.fecha_desde.slice(0, 7);
 const [anio, numero] = mes.split('-').map(Number);
 const nombres = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
 const columnas = Array.from({length:new Date(Date.UTC(anio,numero,0)).getUTCDate()}, (_,i) => {
   const dia = i+1, semana = new Date(Date.UTC(anio,numero-1,dia)).getUTCDay();
   const fechaDia=`${mes}-${String(dia).padStart(2,'0')}`;
   const especial=(datos.calculo.reglas?.excepciones || []).find((e)=>e.fecha===fechaDia);
   const general=(datos.calculo.reglas?.calendario_fichaya || []).some((e)=>e.fecha===fechaDia && e.sucursal_id===0 && e.sector_id===0);
   return {fecha:fechaDia, nombre:nombres[semana], finSemana:semana===0 || semana===6, noLaborable:semana===0 || (especial?especial.tipo==='no_laborable':(datos.calculo.reglas?.no_laborables || []).includes(fechaDia) || general), especial:especial?.tipo==='especial'};
 });
 const filas = new Map(), q = busqueda.trim().toLocaleLowerCase('es');
 for (const d of datos.calculo.dias) {
   if (!d.fecha.startsWith(mes+'-') || (sucursal && String(d.sucursal_id)!==String(sucursal))) continue;
   if (!`${d.empleado} ${d.legajo ?? ''}`.toLocaleLowerCase('es').includes(q)) continue;
   const key = String(d.empleado_id);
   if (!filas.has(key)) filas.set(key,{empleado_id:d.empleado_id,empleado:d.empleado,legajo:d.legajo,fecha_inicio:d.fecha_inicio,celdas:{},total:0,pendiente:false});
   const f = filas.get(key);
   const c = f.celdas[d.fecha] || {minutos:0,conHoras:false,avisos:[],sinFichadas:true,ausente:false};
   if(d.fuera_periodo) {c.fueraPeriodo=true;f.celdas[d.fecha]=c;continue;}
   c.sinFichadas = c.sinFichadas && d.sin_fichadas === true;
   c.ausente = c.ausente || d.ausente === true;
   if (Number.isFinite(d.limite)) { c.limiteCalculado=d.limite; c.noLaborableCalculado=d.no_laborable; }
   if (Number.isFinite(d.trabajados)) { c.minutos+=d.trabajados; c.conHoras=true; f.total+=d.trabajados; }
   if (d.extras === null) c.sinCalculo=true;
   if (d.motivo || !Number.isFinite(d.trabajados)) { c.avisos.push(d.motivo || 'Horas no disponibles'); f.pendiente=true; }
   f.celdas[d.fecha]=c;
 }
 for (const f of filas.values()) {
   for(const col of columnas) if(f.fecha_inicio && col.fecha<f.fecha_inicio) f.celdas[col.fecha]={minutos:0,conHoras:false,avisos:[],fueraPeriodo:true};
   for (const [fechaDia, c] of Object.entries(f.celdas)) {
   if(c.fueraPeriodo) {c.diferencia=null;continue;}
   const semana = new Date(fechaDia+'T00:00:00Z').getUTCDay();
   const especial=(datos.calculo.reglas?.excepciones || []).find((e)=>e.fecha===fechaDia);
   c.noLaborable = c.noLaborableCalculado ?? (semana===0 || (especial?especial.tipo==='no_laborable':(datos.calculo.reglas?.no_laborables || []).includes(fechaDia)));
   const limite = c.limiteCalculado ?? (c.noLaborable ? 0 : especial?.tipo==='especial'?especial.limite:datos.calculo.reglas?.[semana===6?'sabado':'semana']);
   c.limite = Number.isFinite(limite) ? limite : null;
   c.ausente = c.ausente && c.sinFichadas && !c.avisos.length;
   c.diferencia = c.sinFichadas && !c.avisos.length ? 0 : c.conHoras && !c.sinCalculo && c.limite!==null ? Math.max(0,c.minutos-c.limite) : null;
   }
 }
 return {mes,columnas,filas:[...filas.values()].sort((a,b)=>a.empleado.localeCompare(b.empleado,'es'))};
}

async function vFichaya() {
 let datos=null, secuencia=0, timer;
 const horas=(m) => { const minutos=Math.round(m); return `${Math.floor(minutos/60)}:${String(minutos%60).padStart(2,'0')}`; };
 main.innerHTML=`<h2>Horas del personal · Logística</h2>
 <p>Personal habilitado por puesto o excepción individual. Consulta online de Fichaya · Casa Central y Dolores. Horas expresadas como horas:minutos.</p>
 <div class="card row"><label>Mes<input id="fmes" type="month" min="2000-01" max="2100-12" value="${CFG.hoy.slice(0,7)}"></label>
 <label>Sede<select id="fsede"><option value="">Ambas sedes</option></select></label>
 <label>Buscar empleado o legajo<input id="fbuscar" type="search"></label>
 <button id="factualizar">Actualizar</button><button id="fexcel" class="sec">Descargar Excel</button><label>Actualizar cada minuto<input id="fauto" type="checkbox" checked></label></div>
 <div class="card"><h3>Reglas de horas extras del mes</h3><p>Sumamos los tramos completos de cada día y calculamos lo que supera el límite. Los días cortos no descuentan extras de otros días. Guardar afecta solo al mes seleccionado.</p>
 <div class="row"><label>Lunes a viernes (horas)<input id="freg-semana" type="number" min="0" max="24" step="0.25" value="8"></label>
 <label>Sábado (horas)<input id="freg-sabado" type="number" min="0" max="24" step="0.25" value="4"></label>
 <label>Domingo: no laborable<input id="freg-domingo" type="number" value="0" readonly></label>
 <button id="freg-guardar" disabled>Guardar reglas y recalcular</button></div>
 <h3>Calendario de excepciones</h3><p>Seleccioná un día para indicar si es no laborable o tiene una jornada especial. Las excepciones locales aplican a todo el personal de esta empresa. Los domingos son siempre no laborables.</p>
 <button id="fcal-importar" class="sec" disabled>Traer calendario de Fichaya</button><p id="fcal-estado" role="status"></p>
 <div id="fcal-dias" class="calendario-mes"></div>
 <div id="fcal-editor" class="card" hidden><h3 id="fcal-fecha"></h3><p id="fcal-origen"></p><div class="row">
 <label>Tipo<select id="fcal-tipo"><option value="no_laborable">No laborable</option><option value="especial">Jornada especial</option><option value="normal">Jornada habitual (excepción local)</option></select></label>
 <label id="fcal-limite-label" hidden>Límite en horas<input id="fcal-limite" type="number" min="0" max="24" step="0.25" value="4"></label>
 <label>Motivo (opcional)<input id="fcal-motivo" maxlength="300"></label>
 <button id="fcal-aplicar" class="sec">Aplicar al calendario</button><button id="fcal-quitar" class="sec">Quitar excepción local</button></div></div>
 <p>Los cambios se aplican al cálculo al pulsar «Guardar reglas y recalcular». Traer Fichaya reemplaza la copia importada de este mes, conserva tus excepciones y respeta los ámbitos de sucursal y sector. Una excepción local tiene prioridad sobre Fichaya.</p><p id="freg-estado" role="status"></p></div>
 <details class="card"><summary>Fechas de inicio por empleado · carga manual o archivo</summary>
 <p>Se cuentan las horas desde el 01/12/2026, salvo que indiques una fecha posterior para una persona. Los días anteriores quedan fuera de período. Una fecha vacía restablece el inicio general; no cambia la fecha de ingreso en Fichaya.</p>
 <div class="row"><button id="faltas-cargar" class="sec">Cargar personal del mes</button><button id="faltas-guardar" disabled>Guardar fechas editadas</button></div><div id="faltas-tabla"></div>
 <h3>Importar desde CSV</h3><p>Columnas: <b>legajo</b> y <b>fecha_inicio</b>. Fechas dd/mm/aaaa o aaaa-mm-dd. Podés guardar el archivo desde Excel como CSV UTF-8, separado por comas o punto y coma. Los legajos se vinculan al personal devuelto por Fichaya en el mes seleccionado.</p>
 <a download="plantilla-altas.csv" href="data:text/csv;charset=utf-8,%EF%BB%BFlegajo%3Bfecha_inicio%0D%0A">Descargar plantilla CSV</a>
 <div class="row"><input id="faltas-archivo" type="file" accept=".csv,text/csv"><button id="faltas-revisar" class="sec">Revisar archivo</button><button id="faltas-aplicar" disabled>Aplicar importación</button></div><p id="faltas-estado" role="status"></p><div id="faltas-preview"></div></details>
 <p id="festado" role="status"></p><div id="fresultado"></div>
 <div class="card"><p>El resumen por fichadas suma los tramos completos, sin los descansos entre tramos. Las extras se calculan diariamente con los límites guardados para este mes y luego se suman. Los turnos nocturnos se asignan al día de ingreso. Las jornadas con fichadas incompletas, superpuestas, salidas automáticas o estado revisar quedan pendientes de revisión.</p>
 <p>La información de aprobación e importes estimados de Fichaya se muestra aparte: usa sus horarios programados y sus estados de aprobación.</p>
 <p>Extras detectadas = excedente sobre lo programado. Extras aprobadas incluye aprobadas, liquidadas y compensadas: no son necesariamente horas pendientes de pago y no se suman al excedente. Una jornada «revisar» requiere corregir sus fichajes aunque muestre cero extras. Un turno abierto solo suma pares de entrada/salida completos.</p>
 <p>El importe se calcula con las extras de este sistema y la tarifa mensual asignada. No depende de la aprobación en Fichaya. Se suman tramos completos, incluidos cierres automáticos, y se conservan sus advertencias para revisar. No registra pagos ni cierra liquidaciones.</p><a href="#tarifas-extras">Administrar tarifas de horas extras por puesto</a></div>`;
 const raiz=$('#fresultado'), estado=$('#festado'), mes=$('#fmes'), sede=$('#fsede'), buscar=$('#fbuscar'), auto=$('#fauto'), boton=$('#factualizar');
 const altasEditor=iniciarAltasFichaya(mes,cargar);
 const reglaEstado=$('#freg-estado'), guardarReglas=$('#freg-guardar');
 const camposReglas=['semana','sabado','domingo'];
 let solicitudReglas=0;
 let excepciones=[], calendarioFichaya=[], diaElegido='', calendarioListo=false;
 const calEstado=$('#fcal-estado'), importar=$('#fcal-importar');
 function dibujarCalendario() {
   const [anio,numero]=mes.value.split('-').map(Number);
   if(!anio || !numero) { $('#fcal-dias').innerHTML=''; return; }
   const inicio=(new Date(Date.UTC(anio,numero-1,1)).getUTCDay()+6)%7;
   const cantidad=new Date(Date.UTC(anio,numero,0)).getUTCDate();
   $('#fcal-dias').innerHTML=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map((d)=>`<b class="calendario-cabecera">${d}</b>`).join('')+'<span></span>'.repeat(inicio)+Array.from({length:cantidad},(_,i)=>{
     const f=`${mes.value}-${String(i+1).padStart(2,'0')}`, domingo=new Date(f+'T00:00:00Z').getUTCDay()===0;
     const local=excepciones.find((e)=>e.fecha===f), remotos=calendarioFichaya.filter((e)=>e.fecha===f);
     const texto=domingo?'No laborable':local?local.tipo==='especial'?`Especial: ${horas(local.limite)}`:local.tipo==='normal'?'Habitual':'No laborable':remotos.length?'Fichaya':'Habitual';
     const clase=domingo || local?.tipo==='no_laborable'?'calendario-no-laborable':local?.tipo==='especial'?'calendario-especial':remotos.length?'calendario-fichaya':'';
     return `<button type="button" data-cal-dia="${f}" class="sec calendario-dia ${clase}" ${calendarioListo?'':'disabled'} aria-pressed="${diaElegido===f}" aria-label="${fecha(f)}: ${esc(texto)}"><b>${i+1}</b><small>${esc(texto)}</small>${local?.motivo?`<small>${esc(local.motivo)}</small>`:''}</button>`;
   }).join('');
 }
 function elegirDia(f) {
   diaElegido=f; dibujarCalendario();
   $('#fcal-editor').hidden=false; $('#fcal-fecha').textContent=fecha(f);
   const local=excepciones.find((e)=>e.fecha===f), domingo=new Date(f+'T00:00:00Z').getUTCDay()===0;
   const remotos=calendarioFichaya.filter((e)=>e.fecha===f);
   $('#fcal-origen').textContent=domingo?'Domingo no laborable.':remotos.map((r)=>`Fichaya: ${r.motivo || 'Sin motivo'} · ${r.sucursal_id?'Sucursal '+r.sucursal_id:'Todas las sucursales'} · ${r.sector_id?'Sector '+r.sector_id:'Todos los sectores'}`).join(' | ') || 'Sin registros de Fichaya para esta fecha.';
   $('#fcal-tipo').value=local?.tipo || 'no_laborable';
   $('#fcal-limite').value=local?.tipo==='especial'?local.limite/60:4;
   $('#fcal-motivo').value=local?.motivo || '';
   $('#fcal-limite-label').hidden=$('#fcal-tipo').value!=='especial';
   for(const id of ['fcal-tipo','fcal-limite','fcal-motivo','fcal-aplicar','fcal-quitar']) $('#'+id).disabled=domingo;
 }
 $('#fcal-dias').onclick=(e)=>{ const b=e.target.closest('[data-cal-dia]'); if(b && calendarioListo) elegirDia(b.dataset.calDia); };
 $('#fcal-tipo').onchange=()=>{ $('#fcal-limite-label').hidden=$('#fcal-tipo').value!=='especial'; };
 $('#fcal-aplicar').onclick=()=>{
   if(!calendarioListo || !diaElegido) return;
   const tipo=$('#fcal-tipo').value, valor=$('#fcal-limite').value, limite=Number(valor)*60;
   if(tipo==='especial' && (valor==='' || !Number.isInteger(limite) || limite<0 || limite>1440)) {calEstado.textContent='Ingresá un límite entre 0 y 24 horas.';return;}
   excepciones=excepciones.filter((e)=>e.fecha!==diaElegido);
   excepciones.push({fecha:diaElegido,tipo,limite:tipo==='especial'?limite:null,motivo:$('#fcal-motivo').value.trim()});
   calEstado.textContent='Cambios pendientes de guardar.'; elegirDia(diaElegido);
 };
 $('#fcal-quitar').onclick=()=>{
   if(!calendarioListo) return;
   excepciones=excepciones.filter((e)=>e.fecha!==diaElegido);
   calEstado.textContent='Excepción local quitada. Se aplicará la regla habitual o la de Fichaya al guardar.'; elegirDia(diaElegido);
 };
 importar.onclick=async()=>{
   const periodo=mes.value, solicitud=solicitudReglas;
   importar.disabled=true; guardarReglas.disabled=true; calEstado.textContent='Consultando calendario de Fichaya…';
   try {
     const r=await api('/api/fichaya/calendario?mes='+encodeURIComponent(periodo));
     if(!raiz.isConnected || solicitud!==solicitudReglas) return;
     calendarioFichaya=r.registros; dibujarCalendario(); if(diaElegido) elegirDia(diaElegido);
     calEstado.textContent=`Se trajeron ${r.registros.length} registros. Guardá las reglas para aplicarlos.`;
   } catch(e) {if(raiz.isConnected && solicitud===solicitudReglas) calEstado.textContent=e.message+' Se conserva el calendario anterior.';}
   finally {if(raiz.isConnected && solicitud===solicitudReglas) {importar.disabled=!calendarioListo;guardarReglas.disabled=!calendarioListo;}}
 };
 const llenarReglas=(reglas) => {
   camposReglas.forEach((k) => { $('#freg-'+k).value=reglas[k]===null?'':reglas[k]/60; });
   excepciones=[...(reglas.excepciones || [])];
   for(const f of reglas.no_laborables || []) if(!excepciones.some((e)=>e.fecha===f)) excepciones.push({fecha:f,tipo:'no_laborable',limite:null,motivo:'Día no laborable local'});
   calendarioFichaya=reglas.calendario_fichaya || [];
   calendarioListo=true; importar.disabled=false; dibujarCalendario();
 };
 async function cargarReglas() {
   const actual=++solicitudReglas, periodo=mes.value;
   guardarReglas.disabled=true;
   calendarioListo=false; importar.disabled=true; diaElegido=''; excepciones=[]; calendarioFichaya=[];
   $('#fcal-editor').hidden=true; calEstado.textContent=''; dibujarCalendario();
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
     if(c?.fueraPeriodo) return '<td class="c matriz-sin-datos"><small>Fuera de período</small></td>';
     if(!c) return '<td class="c matriz-sin-datos" title="Sin registro para este día">—</td>';
     if(c.ausente) return '<td class="c matriz-ausente" title="Sin fichadas: no suma ni resta horas"><strong>Ausente</strong><small>Sin fichadas</small></td>';
     const aviso=c.avisos.join(' · ');
     const diferencia=c.diferencia===null?'Pendiente':`${c.diferencia>0?'+':c.diferencia<0?'−':''}${horas(Math.abs(c.diferencia))}`;
     const color=c.diferencia===null?'':c.diferencia>0?'matriz-diferencia-positiva':c.diferencia<0?'matriz-diferencia-negativa':'';
     return `<td class="c ${aviso?'matriz-revisar':''}" title="${esc(aviso || 'Horas trabajadas por tramos completos')}">${c.conHoras?horas(c.minutos):'—'}${aviso?'<span aria-label="Revisar"> *</span>':''}<small class="${color}" title="${c.limite===null?'Límite sin definir':'Solo el excedente sobre '+horas(c.limite)}">Extras: ${diferencia}</small></td>`;
   };
   return `<div class="card"><h3>Horas trabajadas por día · ${esc(matriz.mes)}</h3>
     <p class="muted">Horas:minutos. — = sin registro o sin horas disponibles; Ausente = día laborable pasado sin fichadas, sin sumar ni restar horas. 0:00 = jornada sin horas. * = revisar el detalle diario; el total suma las horas disponibles.</p>
     <p class="muted">Extras = solo las horas que superan el límite del día. Media jornada, salida anticipada y ausencias no descuentan horas ni extras de otros días. Domingos y fechas no laborables tienen límite 0:00.</p>
     ${matriz.filas.length?`<div class="scroll matriz-horas-scroll" role="region" aria-label="Horas trabajadas por empleado y día" tabindex="0"><table class="matriz-horas"><thead><tr><th scope="col" class="matriz-persona">Empleado / legajo</th>
     ${matriz.columnas.map((c)=>`<th scope="col" class="c ${c.finSemana || c.noLaborable?'matriz-fin-semana':''}"><span>${fecha(c.fecha).slice(0,5)}</span><small>${c.nombre}</small>${c.noLaborable?'<small>No laborable</small>':c.especial?'<small>Jornada especial</small>':''}</th>`).join('')}<th scope="col" class="c">Total mes</th></tr></thead>
     <tbody>${matriz.filas.map((f)=>`<tr><th scope="row" class="matriz-persona">${esc(f.empleado)}<small>Legajo: ${esc(f.legajo ?? '—')}</small></th>${matriz.columnas.map((c)=>celda(f.celdas[c.fecha])).join('')}<td class="c"><b>${horas(f.total)}${f.pendiente?' *':''}</b></td></tr>`).join('')}</tbody>
     </table></div>`:'<p>No hay empleados para los filtros seleccionados.</p>'}</div>`;
 }
 function tablaCalculo() {
   if(!datos.calculo) return '';
   const q=buscar.value.trim().toLocaleLowerCase('es');
   const filas=datos.calculo.resumen.filter((r) => (!sede.value || String(r.sucursal_id)===sede.value) && `${r.empleado} ${r.legajo || ''}`.toLocaleLowerCase('es').includes(q));
   const estadoPago=(r) => { const p=datos.resumen.find(p=>p.empleado_id===r.empleado_id && p.sucursal_id===r.sucursal_id); return `<small>${esc(p?.puesto || 'Puesto sin vincular')} · ${p?.habilitado_pago?'Habilitado para extras':'No habilitado para pago'}</small>`; };
   const mostrar=(n) => n===null?'Pendiente':horas(n);
   const marca=(s) => s?esc(s.replace('T',' ')):'—';
   const total=(k) => horas(filas.reduce((s,r) => s+r[k],0));
   return `<div class="card"><h3>Horas por fichadas y extras calculadas del mes</h3>
   <p>Límites habituales: lunes a viernes ${mostrar(datos.calculo.reglas.semana)} · sábado ${mostrar(datos.calculo.reglas.sabado)} · domingo no laborable (0:00). Las excepciones guardadas del calendario tienen prioridad; las de Fichaya aplican según sucursal y sector. Consultá el límite aplicado en el detalle diario.</p>
   <p>Trabajadas: <b>${total('trabajados')}</b> · Normales calculadas: <b>${total('normales')}</b> · Extras calculadas: <b>${total('extras')}</b></p>
   <p>Las extras se calculan con las reglas guardadas del mes, independientemente de la aprobación en Fichaya. Las advertencias no bloquean el cálculo de los tramos completos disponibles; los tramos incompletos se excluyen y deben revisarse. Las ausencias sin fichadas no suman ni restan horas. Este cálculo no genera pagos.</p>
   <div class="scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Sede</th><th>Trabajadas</th><th>Normales</th><th>Extras calculadas</th><th>Días pendientes</th><th>Detalle diario y tramos</th></tr></thead><tbody>
   ${filas.map((r) => `<tr><td>${esc(r.legajo)}</td><td>${esc(r.empleado)}${estadoPago(r)}</td><td>${esc(r.sucursal)}</td><td>${horas(r.trabajados)}</td><td>${horas(r.normales)}</td><td><b>${horas(r.extras)}</b></td><td>${r.pendientes}</td><td><details><summary>Ver días</summary>
   ${datos.calculo.dias.filter((d) => d.empleado_id===r.empleado_id && d.sucursal_id===r.sucursal_id).sort((a,b) => a.fecha.localeCompare(b.fecha)).map((d) => `<div class="card"><b>${fecha(d.fecha)}</b>
   ${d.ausente?'<p class="matriz-diferencia-negativa">Ausente: sin fichadas, sin sumar ni restar horas.</p>':''}
   <p>Trabajadas: ${mostrar(d.trabajados)} · Límite: ${mostrar(d.limite)} · Normales: ${mostrar(d.normales)} · Extras: ${mostrar(d.extras)}</p>
   ${d.excepcion_motivo?`<p>${esc(d.excepcion_motivo)}</p>`:''}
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
   raiz.innerHTML=tablaMensual()+tablaCalculo()+`<div class="card"><h3>Liquidación calculada con las reglas del mes</h3><p>Cobran extras el gerente, operarios de almacén, analista de logística, supervisor de almacén y jefe de almacén. Podés habilitar otras personas en <a href="#empleados">Empleados</a> con "Autorizar horas extras por excepción". Cada persona necesita una tarifa mensual de su puesto.</p><p>Total con tarifa asignada: <strong>${money(filas.reduce((s,r) => s+Math.round((r.importe || 0)*100),0)/100)}</strong> · ${filas.filter((r) => r.minutos_a_liquidar>0 && r.importe===null).length} personas con horas sin valorizar.</p><div class="scroll"><table><thead><tr><th>Empleado / puesto</th><th>Sede</th><th>Horas a liquidar</th><th>Tarifa del mes</th><th>Importe estimado</th></tr></thead><tbody>${filas.map((r) => `<tr><td>${esc(r.empleado)}<div class="muted">${esc(r.puesto || 'Puesto sin vincular: revisar legajo en Empleados')} · ${esc(r.sector_nombre || 'Sin sector')}</div></td><td>${esc(r.sucursal)}</td><td>${horas(r.minutos_a_liquidar)}</td><td><select data-ftarifa="${r.empleado_id}" ${r.habilitado_pago?'':'disabled'}><option value="0">Sin tarifa</option>${datos.tarifas.filter(t => r.tarifas_permitidas.includes(t.id)).map((t) => `<option value="${t.id}" ${r.tarifa_id===t.id?'selected':''}>${esc(t.tipo)} · ${money(t.importe)}/h</option>`).join('')}</select></td><td>${!r.habilitado_pago?'No habilitado':r.importe===null?'Sin tarifa compatible':money(r.importe)}</td></tr>`).join('')}</tbody></table></div><p>${datos.tarifas.length?'':'Cargá primero las tarifas del mes en Configurar importes por puesto y mes.'}</p></div>`+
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
 $('#fexcel').onclick=async()=>{
   const b=$('#fexcel');b.disabled=true;
   try {
     const params=new URLSearchParams({mes:mes.value,sucursal:sede.value,busqueda:buscar.value});
     const r=await fetch('/api/fichaya/excel?'+params);
     if(!r.ok) {const error=await r.json();throw new Error(error.error || 'No se pudo generar el Excel');}
     const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');
     a.href=url;a.download=`horas-extras-${mes.value}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   } catch(e) {estado.textContent=e.message;} finally {b.disabled=false;}
 };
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
     reglas.no_laborables=[];
     reglas.excepciones=excepciones;
     reglas.calendario_fichaya=calendarioFichaya;
     await api('/api/fichaya/reglas',{method:'PUT',body:{mes:periodo,reglas}});
     if(!raiz.isConnected || mes.value!==periodo) return;
     reglaEstado.textContent='Reglas guardadas para '+periodo;
     calEstado.textContent='Calendario guardado.';
     await cargar();
   } catch(e) { if(raiz.isConnected && mes.value===periodo) reglaEstado.textContent=e.message; }
   finally { if(raiz.isConnected && mes.value===periodo) guardarReglas.disabled=false; }
 };
 mes.onchange=() => { datos=null; raiz.innerHTML=''; altasEditor.reset(); cargarReglas(); cargar(); };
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
