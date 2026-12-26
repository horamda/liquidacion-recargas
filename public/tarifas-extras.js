/* global api, main, CFG, $, $$, esc, money, toast, tryRun, cabeceraTarifas */
async function vTarifasExtras() {
 const base='/api/horas-extras/tarifas';
 let tarifas=[], cerrado=true, solicitud=0, mesCargado='';
 main.innerHTML=`${cabeceraTarifas('extras')}<h3>Tarifas de horas extras por puesto</h3>
 <p>Cobran extras el gerente, operarios de almacén, analista de logística, supervisor de almacén y jefe de almacén. Podés habilitar otras personas en <a href="#empleados">Empleados</a> con "Autorizar horas extras por excepción". Cada persona necesita una tarifa mensual de su puesto.</p>
 <div class="card row"><label>Mes de vigencia<input id="tex-mes" type="month" min="2000-01" max="2100-12" value="${CFG.hoy.slice(0,7)}"></label><button id="tex-ver" class="sec">Actualizar</button><span id="tex-estado" role="status"></span></div>
 <div class="card"><h3 id="tex-titulo">Nueva tarifa</h3><form id="tex-form" class="row"><input id="tex-id" type="hidden">
 <label>Puesto<input id="tex-puesto" list="tex-puestos" maxlength="100" required placeholder="Operario de almacén…"><datalist id="tex-puestos"><option value="OPERARIO DE ALMACEN"><option value="ANALISTA DE LOGISTICA"><option value="SUPERVISOR DE ALMACEN"><option value="GERENTE"><option value="JEFE DE ALMACEN"></datalist></label>
 <label>Importe por hora extra ($)<input id="tex-importe" type="number" min="0.01" max="999999999" step="0.01" required></label>
 <button id="tex-guardar" disabled>Crear tarifa</button><button id="tex-cancelar" type="button" class="sec">Cancelar edición</button></form>
 <p class="muted">Una tarifa por puesto y mes. Modificar el importe actualiza las estimaciones del mes abierto. Las tarifas usadas por jornadas o asignadas a personas no se pueden eliminar.</p></div>
 <div class="card"><h3>Tarifas del mes</h3><div id="tex-tabla"></div></div>
 <p><a href="#horas-extras">Asignar tarifas al personal de Fichaya</a> · <a href="#horas-manuales">Carga manual de horas extras</a></p>`;
 const mes=$('#tex-mes'),form=$('#tex-form'),estado=$('#tex-estado'),tabla=$('#tex-tabla');
 function limpiar() {
   $('#tex-id').value=''; $('#tex-puesto').value=''; $('#tex-importe').value='';
   $('#tex-titulo').textContent='Nueva tarifa'; $('#tex-guardar').textContent='Crear tarifa';
 }
 function bloquear(valor) {
   $$('#tex-form input, #tex-form button, #tex-tabla button').forEach((el)=>{el.disabled=valor;});
 }
 function dibujar() {
   estado.textContent=cerrado?'Mes cerrado: las tarifas no se pueden modificar.':'Mes abierto';
   tabla.innerHTML=tarifas.length?`<div class="scroll"><table><thead><tr><th>Puesto</th><th>Mes de vigencia</th><th class="n">Importe por hora extra</th><th>Acciones</th></tr></thead><tbody>${tarifas.map((t)=>`<tr><td>${esc(t.tipo)}</td><td>${esc(t.mes)}</td><td class="n">${money(t.importe)}</td><td><button type="button" class="sec chico" data-tex-editar="${t.id}">Editar</button> <button type="button" class="peligro chico" data-tex-eliminar="${t.id}">Eliminar</button></td></tr>`).join('')}</tbody></table></div>`:'<p>No hay tarifas cargadas para este mes. Agregá un puesto y su importe.</p>';
   $$('[data-tex-editar]').forEach((b)=>{b.onclick=()=>{
     if(cerrado || mes.value!==mesCargado) return;
     const t=tarifas.find((t)=>t.id===Number(b.dataset.texEditar));
     $('#tex-id').value=t.id;$('#tex-puesto').value=t.tipo;$('#tex-importe').value=t.importe;
     $('#tex-titulo').textContent='Editar tarifa';$('#tex-guardar').textContent='Guardar cambios';
     $('#tex-puesto').focus();
   };});
   $$('[data-tex-eliminar]').forEach((b)=>{b.onclick=tryRun(async()=>{
     if(cerrado || mes.value!==mesCargado) return;
     const t=tarifas.find((t)=>t.id===Number(b.dataset.texEliminar));
     if(!window.confirm(`¿Eliminar la tarifa de ${t.tipo} de ${t.mes} por ${money(t.importe)} por hora?`)) return;
     const actual=solicitud;bloquear(true);
     try {await api(base+'/'+t.id,{method:'DELETE'});if(actual!==solicitud)return;limpiar();await cargar();toast('Tarifa eliminada');}
     finally {if(actual===solicitud)bloquear(cerrado);}
   });});
   bloquear(cerrado);
 }
 async function cargar() {
   const valor=mes.value, actual=++solicitud;
   cerrado=true;mesCargado='';bloquear(true);estado.textContent='Cargando tarifas…';tabla.innerHTML='';
   try {
     const [lista,estadoMes]=await Promise.all([api(base+'?mes='+encodeURIComponent(valor)),api(base+'/estado?mes='+encodeURIComponent(valor))]);
     if(actual!==solicitud || !tabla.isConnected) return;
     tarifas=lista;cerrado=estadoMes.cerrado;mesCargado=valor;dibujar();
   } catch(e) {if(actual===solicitud && tabla.isConnected)estado.textContent=e.message;throw e;}
 }
 form.onsubmit=tryRun(async(e)=>{
   e.preventDefault();
   if(cerrado || mes.value!==mesCargado) throw new Error('Actualizá un mes abierto antes de guardar');
   const actual=solicitud,id=$('#tex-id').value;
   const body={mes:mesCargado,tipo:$('#tex-puesto').value,importe:$('#tex-importe').value};
   bloquear(true);
   try {
     await api(base+(id?'/'+id:''),{method:id?'PUT':'POST',body});
     if(actual!==solicitud) return;
     limpiar();await cargar();toast('Tarifa guardada');
   } finally {if(actual===solicitud)bloquear(cerrado);}
 });
 $('#tex-cancelar').onclick=limpiar;
 mes.onchange=tryRun(async()=>{limpiar();await cargar();});
 $('#tex-ver').onclick=tryRun(async()=>{limpiar();await cargar();});
 await cargar();
}
