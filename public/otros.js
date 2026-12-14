/* global api, main, CFG, $, $$, esc, fecha, money, toast, tryRun, abrir, sucNombre */
async function vOtros() {
  const emps = await api('/api/empleados');
  let conceptos = await api('/api/conceptos');
  main.innerHTML = `<h2>Otros conceptos: carga diaria</h2>
    <p>Cargá conceptos de empleados o gastos generales sin empleado. Se pagan al confirmar la liquidación semanal. <a href="#directos">Emitir un recibo directo</a></p>
    <form id="of" class="card"><input type="hidden" id="oid">
    <div class="row">
      <label>Fecha<input required type="date" id="ofecha" value="${CFG.hoy}"></label>
      <label>Empleado<select required id="oemp"><option value="">Elegir empleado o gasto general</option><option value="general">Sin empleado (gasto general)</option>${emps.map((e) => `<option value="${e.id}">${esc(e.nombre)}${e.activo ? '' : ' (inactivo)'}</option>`).join('')}</select></label>
      <label>Sucursal<select id="osuc">${CFG.sucursales.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('')}</select></label>
      <div><label>Concepto<select required id="ocon"></select></label>
        <div style="display:flex;gap:4px;margin-top:6px"><button type="button" class="sec chico" id="cadd">+ Nuevo</button><button type="button" class="sec chico" id="cedit">Editar</button><button type="button" class="peligro chico" id="cdel">Eliminar</button></div>
      </div>
      <label>Importe<input required type="number" min="0.01" step="0.01" id="oimp"></label>
      <label>Detalle opcional<input id="odet"></label>
      <button id="osave" type="submit">Guardar pendiente</button><button id="ocancel" type="button" class="sec">Cancelar edición</button>
    </div></form>
    <div class="card"><div class="row"><label>Buscar empleado o concepto<input id="obuscar"></label><label>Estado<select id="oestado"><option value="pendiente">Pendientes</option><option value="todos">Todos</option><option value="liquidado">Liquidados</option></select></label></div><div id="olist"></div></div>
    <h2>Liquidación semanal de otros conceptos</h2>
    <p>Incluye todos los pendientes hasta la fecha de pago elegida inclusive, sin límite de antigüedad. Por defecto se paga los viernes; podés confirmar otra fecha. Un recibo por empleado y sucursal. Los gastos sin empleado se agrupan en un recibo por sucursal.</p>
    <div class="card"><div class="row"><label>Fecha de pago<input type="date" id="oviernes" value="${CFG.viernes}"></label><button id="ocalc">Calcular</button></div><div id="oprev"></div></div>
    <h3>Liquidaciones de otros conceptos</h3><div class="card" id="ohist"></div>`;
  $('#osuc').value = CFG.config.sucursal_por_defecto;
  let movimientos = [];
  let fechaAceptada = CFG.viernes;
  let solicitudPreview = 0;
  function aceptarFecha() {
    const valor = $('#oviernes').value;
    if (!valor) throw new Error('Elegí la fecha de pago');
    if (valor !== fechaAceptada && new Date(valor + 'T00:00:00Z').getUTCDay() !== 5) {
      if (!window.confirm(`El ${fecha(valor)} no es viernes. ¿Querés cambiar la fecha de pago y procesar todos los pendientes hasta ese día inclusive?`)) {
        $('#oviernes').value = fechaAceptada;
        return false;
      }
    }
    fechaAceptada = valor;
    return true;
  }
  function opciones(nombre = '') {
    $('#ocon').innerHTML = '<option value="">Elegir concepto</option>' + conceptos.map((c) => `<option value="${esc(c.nombre)}">${esc(c.nombre)}</option>`).join('');
    // Permite conservar el texto de una carga anterior aunque se haya quitado del catálogo.
    if (nombre && !conceptos.some((c) => c.nombre === nombre)) {
      const option = document.createElement('option'); option.value = nombre; option.textContent = nombre + ' (anterior)'; $('#ocon').appendChild(option);
    }
    $('#ocon').value = nombre;
    botonesConcepto();
  }
  function elegido() { return conceptos.find((c) => c.nombre === $('#ocon').value); }
  function botonesConcepto() { $('#cedit').disabled = $('#cdel').disabled = !elegido(); }
  $('#ocon').onchange = botonesConcepto;
  $('#cadd').onclick = tryRun(async () => {
    const nombre = window.prompt('Nombre del nuevo concepto (ej.: Mano a mano):');
    if (nombre === null) return;
    const c = await api('/api/conceptos', { body: { nombre } });
    conceptos = await api('/api/conceptos'); opciones(c.nombre); toast('Concepto agregado');
  });
  $('#cedit').onclick = tryRun(async () => {
    const c = elegido(); if (!c) return;
    const nombre = window.prompt('Nuevo nombre del concepto. Las cargas anteriores conservan su nombre.', c.nombre);
    if (nombre === null) return;
    const nuevo = await api('/api/conceptos/' + c.id, { method: 'PUT', body: { nombre } });
    conceptos = await api('/api/conceptos'); opciones(nuevo.nombre); toast('Concepto actualizado');
  });
  $('#cdel').onclick = tryRun(async () => {
    const c = elegido(); if (!c || !window.confirm(`¿Eliminar "${c.nombre}" de la lista de conceptos? Las cargas y recibos existentes se conservan.`)) return;
    await api('/api/conceptos/' + c.id, { method: 'DELETE' });
    conceptos = await api('/api/conceptos'); opciones(); toast('Concepto eliminado');
  });
  opciones();
  function limpiar() { $('#oid').value = ''; $('#oimp').value = ''; $('#odet').value = ''; $('#osave').textContent = 'Guardar pendiente'; }
  function dibujar() {
    const q = $('#obuscar').value.toLocaleLowerCase();
    const estado = $('#oestado').value;
    const filas = movimientos.filter((m) => `${m.empleado} ${m.concepto}`.toLocaleLowerCase().includes(q) && (estado === 'todos' || (estado === 'liquidado' ? m.liquidacion_id : !m.liquidacion_id)));
    $('#olist').innerHTML = `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Empleado</th><th>Sucursal</th><th>Concepto</th><th>Importe</th><th>Estado</th><th></th></tr></thead><tbody>${filas.map((m) => `<tr><td>${fecha(m.fecha)}</td><td>${esc(m.empleado)}</td><td>${esc(m.sucursal)}</td><td>${esc(m.concepto)}<div class="muted">${esc(m.detalle)}</div></td><td>${money(m.importe)}</td><td>${m.liquidacion_id ? `Recibo Nº ${m.recibo_numero}` : 'Pendiente'}</td><td>${m.liquidacion_id ? '' : `<button data-oedit="${m.id}" class="sec">Editar</button> <button data-odel="${m.id}" class="peligro">Eliminar</button>`}</td></tr>`).join('')}</tbody></table></div>${filas.length ? '' : '<p>No hay movimientos para este filtro.</p>'}`;
    $$('[data-oedit]').forEach((b) => { b.onclick = () => {
      const m = movimientos.find((x) => x.id === Number(b.dataset.oedit));
      opciones(m.concepto);
      for (const [id, key] of Object.entries({ oid: 'id', ofecha: 'fecha', oemp: 'empleado_id', osuc: 'sucursal_id', ocon: 'concepto', oimp: 'importe', odet: 'detalle' })) $('#' + id).value = key === 'empleado_id' && m[key] == null ? 'general' : m[key];
      $('#osave').textContent = 'Guardar cambios'; $('#of').scrollIntoView({ behavior: 'smooth' });
    }; });
    $$('[data-odel]').forEach((b) => { b.onclick = tryRun(async () => {
      if (!window.confirm('¿Eliminar este movimiento pendiente?')) return;
      await api('/api/otros/' + b.dataset.odel, { method: 'DELETE' }); limpiar(); await actualizar();
    }); });
  }
  async function preview() {
    if (!aceptarFecha()) return;
    const viernes = $('#oviernes').value;
    const solicitud = ++solicitudPreview;
    $('#oprev').innerHTML = 'Calculando…';
    let p;
    try { p = await api('/api/otros-liquidaciones/preview?viernes=' + encodeURIComponent(viernes)); }
    catch (e) { if (!e.vistaDescartada && solicitud === solicitudPreview && $('#oprev')) $('#oprev').textContent = e.message; throw e; }
    if (solicitud !== solicitudPreview || viernes !== $('#oviernes').value) return;
    $('#oprev').innerHTML = `<table><thead><tr><th>Incluir</th><th>Empleado</th><th>Sucursal</th><th>Detalle</th><th>Importe</th></tr></thead><tbody>${p.items.map((i) => `<tr><td><input type="checkbox" checked class="oinc" data-key="${i.empleado_id}|${i.sucursal_id}" data-importe="${i.importe}"></td><td>${esc(i.empleado)}</td><td>${esc(sucNombre(i.sucursal_id))}</td><td>${i.lineas.map((l) => `<div>${fecha(l.fecha)} · ${esc(l.concepto)} · ${money(l.importe)}${l.detalle ? ' · ' + esc(l.detalle) : ''}</div>`).join('')}</td><td>${money(i.importe)}</td></tr>`).join('')}</tbody></table><p>Total seleccionado: <strong id="ototal">${money(p.total)}</strong></p>${p.items.length ? '<button id="oconfirm">Confirmar liquidación</button>' : '<p>No hay conceptos pendientes para este período.</p>'}`;
    const total = () => $$('.oinc').filter((c) => c.checked).reduce((s, c) => s + Number(c.dataset.importe), 0);
    $$('.oinc').forEach((c) => { c.onchange = () => { $('#ototal').textContent = money(total()); }; });
    if ($('#oconfirm')) $('#oconfirm').onclick = tryRun(async () => {
      if (viernes !== $('#oviernes').value) throw new Error('La fecha cambió. Volvé a calcular.');
      if (!total()) throw new Error('Seleccioná al menos un grupo');
      if (!window.confirm(`¿Liquidar otros conceptos del ${fecha(viernes)} por ${money(total())}?`)) return;
      const b = $('#oconfirm'); b.disabled = true;
      try {
        const r = await api('/api/otros-liquidaciones', { body: { viernes, excluir: $$('.oinc').filter((c) => !c.checked).map((c) => c.dataset.key) } });
        toast(`${r.recibos.length} recibo(s) generados`); abrir('/imprimir/recibos?liquidacion_id=' + r.liquidacion.id); limpiar(); await actualizar();
      } finally { b.disabled = false; }
    });
  }
  async function historia() {
    const ls = (await api('/api/liquidaciones')).filter((l) => l.tipo === 'OTROS');
    $('#ohist').innerHTML = ls.length ? `<table><thead><tr><th>#</th><th>Fecha de pago</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>${ls.map((l) => `<tr><td>${l.id}</td><td>${fecha(l.fecha_pago)}</td><td>${money(l.total)}</td><td>${l.anulada ? 'Anulada' : 'Confirmada'}</td><td><button data-oimprimir="${l.id}">Imprimir recibos</button> ${l.anulada ? '' : `<button class="peligro" data-oanular="${l.id}">Anular</button>`}</td></tr>`).join('')}</tbody></table>` : 'Todavía no hay liquidaciones de otros conceptos.';
    $$('[data-oimprimir]').forEach((b) => { b.onclick = () => abrir('/imprimir/recibos?liquidacion_id=' + b.dataset.oimprimir); });
    $$('[data-oanular]').forEach((b) => { b.onclick = tryRun(async () => {
      if (!window.confirm('¿Anular la liquidación y sus recibos? Los conceptos volverán a pendientes.')) return;
      await api('/api/liquidaciones/' + b.dataset.oanular + '/anular', { body: {} }); await actualizar();
    }); });
  }
  async function actualizar() { movimientos = await api('/api/otros'); dibujar(); await preview(); await historia(); }
  $('#of').onsubmit = tryRun(async (e) => {
    e.preventDefault(); const id = $('#oid').value; const b = $('#osave'); b.disabled = true;
    try {
      await api('/api/otros' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: { fecha: $('#ofecha').value, empleado_id: $('#oemp').value === 'general' ? null : Number($('#oemp').value), sucursal_id: Number($('#osuc').value), concepto: $('#ocon').value, importe: Number($('#oimp').value), detalle: $('#odet').value } });
      limpiar(); toast('Movimiento guardado'); await actualizar();
    } finally { b.disabled = false; }
  });
  $('#ocancel').onclick = limpiar; $('#obuscar').oninput = dibujar; $('#oestado').onchange = dibujar;
  $('#ocalc').onclick = tryRun(preview);
  $('#oviernes').onchange = tryRun(async () => {
    solicitudPreview++;
    $('#oprev').textContent = 'Presioná Calcular para ver este período.';
    if (aceptarFecha()) await preview();
  });
  await actualizar();
}
