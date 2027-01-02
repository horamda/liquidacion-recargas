/* global document, window, fetch, location */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const puestoTexto = (p) => ({ CHOFER: 'Chofer', AYUDANTE: 'Ayudante' }[p] || p || '?');
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const main = $('#main');
let CFG = null;
let vistaActual = 0;
const vistaDescartada = () => Object.assign(new Error('La pantalla cambió'), { vistaDescartada: true });
function mostrarError(e) {
  if (e.vistaDescartada) return;
  console.error(e);
  toast(e instanceof TypeError ? 'No se pudo actualizar la pantalla. Volvé a intentarlo.' : e.message, true);
}

function toast(msg, err) {
  const d = document.createElement('div');
  d.textContent = msg; if (err) d.className = 'err';
  $('#toast').appendChild(d);
  setTimeout(() => d.remove(), err ? 7000 : 3500);
}
async function api(url, opts = {}) {
  const vista = vistaActual, hash = location.hash;
  const res = await fetch(url, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.headers || (opts.body ? { 'Content-Type': 'application/json' } : {}),
    body: opts.rawBody || (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  // Una respuesta de la solapa anterior no debe modificar la pantalla actual.
  if (vista !== vistaActual || hash !== location.hash) throw vistaDescartada();
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
const tryRun = (fn) => async (...a) => { try { await fn(...a); } catch (e) { mostrarError(e); } };
const sucNombre = (id) => (CFG.sucursales.find((s) => s.id === id) || {}).nombre || `Suc. ${id}`;
const abrir = (url) => window.open(url, '_blank');

// ================= Liquidación semanal =================
let fechaRecargasAceptada = null;
let solicitudRecargas = 0;
function aceptarFechaRecargas() {
  const valor = $('#viernes').value;
  if (!valor) throw new Error('Elegí la fecha de pago');
  if (valor !== fechaRecargasAceptada && new Date(valor + 'T00:00:00Z').getUTCDay() !== 5) {
    if (!window.confirm(`El ${fecha(valor)} no es viernes. ¿Querés cambiar la fecha de pago y liquidar las recargas pendientes hasta ese día inclusive?`)) {
      $('#viernes').value = fechaRecargasAceptada;
      return false;
    }
  }
  fechaRecargasAceptada = valor;
  return true;
}
async function vLiquidacion() {
  fechaRecargasAceptada = CFG.viernes;
  main.innerHTML = `
  <div class="liquidacion-cabecera"><h2>Liquidación semanal</h2><p>Revisá las recargas pendientes y prepará el pago de tu equipo.</p></div>
  <div class="card liquidacion-filtros"><div class="row">
    <label>Fecha de pago<input type="date" id="viernes" value="${CFG.viernes}"></label>
    <button id="calc">Calcular</button>
    <span class="muted" id="periodo"></span>
  </div>
  <p class="muted">Se toman las recargas pendientes desde el ${fecha(CFG.config.fecha_inicio)} hasta la fecha de pago elegida inclusive. Por defecto se paga los viernes; podés confirmar otra fecha. Antes de calcular se vuelve a leer la planilla.</p>
  </div>
  <div id="res"></div>
  <h3>Liquidaciones anteriores</h3><div id="hist" class="historial-listado"></div>`;
  $('#calc').onclick = tryRun(calcular);
  $('#viernes').onchange = tryRun(async () => {
    solicitudRecargas++;
    $('#res').textContent = 'Presioná Calcular para ver este período.';
    $('#periodo').textContent = '';
    if (aceptarFechaRecargas()) await calcular();
  });
  await historial();
  await calcular();
}
async function calcular() {
  if (!aceptarFechaRecargas()) return;
  const v = $('#viernes').value;
  const solicitud = ++solicitudRecargas;
  $('#res').innerHTML = '<div class="card">Calculando…</div>';
  let p;
  try { p = await api(`/api/liquidaciones/preview?viernes=${v}`); }
  catch (e) { if (!e.vistaDescartada && solicitud === solicitudRecargas && $('#res')) $('#res').textContent = e.message; throw e; }
  if (solicitud !== solicitudRecargas || !$('#viernes') || v !== $('#viernes').value) return;
  $('#periodo').textContent = `Pendientes hasta el ${fecha(p.hasta)} inclusive`;
  const avisos = p.avisos.length ? `<div class="avisos"><b>Atención (${p.avisos.length})</b> — estas recargas NO se incluyen hasta resolverlas:
    <ul>${p.avisos.map((a) => `<li>${esc(a.texto)}</li>`).join('')}</ul>
    <a href="#empleados">Ir a Empleados para vincular nombres o cargar la condición</a></div>` : '';
  const filas = p.items.map((i) => `<tr>
    <td class="c"><input type="checkbox" class="inc" data-k="${i.empleado_id}|${i.sucursal_id}" checked></td>
    <td>${esc(i.legajo ?? '—')}</td><td>${esc(i.empleado)}</td><td>${esc(sucNombre(i.sucursal_id))}</td>
    <td>${i.condicion === 'FIJO' ? 'Permanente' : 'Temporario'}</td>
    <td class="c">${i.cant_chofer || ''}</td><td class="c">${i.cant_ayudante || ''}</td>
    <td class="c">${i.atrasadas ? `<span class="chip pend">${i.atrasadas} atrasada(s)</span>` : ''}</td>
    <td class="n imp" data-v="${i.importe}">${money(i.importe)}</td>
    <td><details><summary>ver</summary><div class="muted">${esc(i.detalle)}</div>
      ${i.lineas.map((l) => `<div class="muted">${fecha(l.fecha)} · ${l.rol === 'CHOFER' ? 'Chofer' : 'Ayudante'} · ${esc(l.camion)} · fila ${l.fila} · ${money(l.importe)}</div>`).join('')}
    </details></td></tr>`).join('');
  $('#res').innerHTML = `${avisos}
    <div class="resumen-tarjetas" aria-live="polite">
      <div class="resumen-tarjeta"><span>Personas que reciben</span><b id="total-personas">0</b><small>Empleados seleccionados</small></div>
      <div class="resumen-tarjeta"><span>Total de recargas</span><b id="total-recargas">0</b><small id="recargas-desglose">Chofer + ayudante</small></div>
      <div class="resumen-tarjeta"><span>Personas únicas a cobrar</span><b id="total-personas-unicas">0</b><small>Con importe positivo, sin repetir entre sucursales</small></div>
      <div class="resumen-tarjeta resumen-importe"><span>Total a pagar</span><b id="tot">${money(p.total)}</b><small>Importe de la selección</small></div>
    </div>
  <div class="card liquidacion-detalle">
    <h3>Detalle por empleado</h3>
    <p class="muted">Concepto del recibo: ${esc(p.concepto)}</p>
    ${p.items.length ? `<div class="scroll"><table><thead><tr><th class="c">Pagar</th><th>Legajo</th><th>Empleado</th><th>Sucursal</th><th>Condición</th><th class="c">Chofer</th><th class="c">Ayudante</th><th></th><th class="n">Importe</th><th>Detalle</th></tr></thead>
    <tbody>${filas}</tbody></table></div>
    <p><button id="conf">Confirmar liquidación y generar recibos</button></p>` : '<p>No hay recargas pendientes para liquidar en este período.</p>'}
  </div>`;
  const recalc = () => {
    const claves = new Set($$('.inc').filter((c) => c.checked).map((c) => c.dataset.k));
    const seleccion = p.items.filter((i) => claves.has(`${i.empleado_id}|${i.sucursal_id}`));
    const resumen = resumenRecargas(seleccion);
    $('#tot').textContent = money(resumen.total);
    $('#total-personas').textContent = resumen.personas;
    $('#total-personas-unicas').textContent = personasUnicasACobrar(seleccion);
    $('#total-recargas').textContent = resumen.recargas;
    $('#recargas-desglose').textContent = `${resumen.chofer} de chofer · ${resumen.ayudante} de ayudante`;
    if ($('#conf')) $('#conf').disabled = !seleccion.length;
  };
  $$('.inc').forEach((c) => { c.onchange = recalc; });
  recalc();
  if ($('#conf')) {
    $('#conf').onclick = tryRun(async () => {
      if (v !== $('#viernes').value) throw new Error('La fecha cambió. Volvé a calcular.');
      const excluir = $$('.inc').filter((c) => !c.checked).map((c) => c.dataset.k);
      if (!window.confirm(`¿Confirmar la liquidación del ${fecha(v)} por ${$('#tot').textContent}? Se numeran los recibos y las recargas quedan pagadas.`)) return;
      $('#conf').disabled = true;
      const r = await api('/api/liquidaciones', { body: { viernes: v, excluir } });
      toast(`Liquidación #${r.liquidacion.id} confirmada: ${r.recibos.length} recibos`);
      abrir(`/imprimir/recibos?liquidacion_id=${r.liquidacion.id}`);
      await historial(); await calcular();
    });
  }
}
function personasUnicasACobrar(items) {
  return new Set(items.filter((i) => Number(i.importe) > 0).map((i) => String(i.empleado_id))).size;
}
function resumenRecargas(items) {
  const chofer = items.reduce((s, i) => s + Number(i.cant_chofer || 0), 0);
  const ayudante = items.reduce((s, i) => s + Number(i.cant_ayudante || 0), 0);
  return { personas: new Set(items.map((i) => i.empleado_id)).size,
    recargas: chofer + ayudante, chofer, ayudante,
    total: Math.round(items.reduce((s, i) => s + Number(i.importe), 0) * 100) / 100 };
}
async function historial() {
  const ls = (await api('/api/liquidaciones')).filter((l) => l.tipo !== 'OTROS');
  $('#hist').innerHTML = ls.length ? `<div class="historial-scroll" role="region" aria-label="Liquidaciones anteriores" tabindex="0"><table>
    <thead><tr><th scope="col">Liquidación</th><th scope="col">Fecha de pago</th><th scope="col">Período</th><th scope="col">Estado</th><th scope="col" class="c">Recibos</th><th scope="col">Números</th><th scope="col" class="n">Total</th><th scope="col">Acciones</th></tr></thead>
    <tbody>${ls.map((l) => `<tr class="${l.anulada ? 'historial-anulada' : ''}">
      <td>#${l.id}</td><td>${fecha(l.fecha_pago)}</td><td>${fecha(l.desde)} al ${fecha(l.hasta)}</td>
      <td><span class="chip ${l.anulada ? 'err' : 'liq'}">${l.anulada ? 'Anulada' : 'Confirmada'}</span></td>
      <td class="c">${l.recibos}</td><td>${l.desde_numero ?? '—'}${l.hasta_numero !== l.desde_numero ? ' a ' + l.hasta_numero : ''}</td>
      <td class="n historial-total">${money(l.total)}</td>
      <td><div class="historial-acciones"><button class="chico sec" data-imp="${l.id}">Imprimir recibos</button>
      ${l.anulada ? '' : `<button class="chico peligro" data-anu="${l.id}">Anular</button>`}</div></td>
    </tr>`).join('')}</tbody></table></div>` : '<div class="card muted">Todavía no hay liquidaciones.</div>';
  $$('[data-imp]').forEach((b) => { b.onclick = () => abrir(`/imprimir/recibos?liquidacion_id=${b.dataset.imp}`); });
  $$('[data-anu]').forEach((b) => {
    b.onclick = tryRun(async () => {
      if (!window.confirm('¿Anular la liquidación? Sus recibos quedan anulados y las recargas vuelven a quedar pendientes.')) return;
      await api(`/api/liquidaciones/${b.dataset.anu}/anular`, { method: 'POST', body: {} });
      toast('Liquidación anulada'); await historial(); await calcular();
    });
  });
}

// ================= Recargas =================
async function vRecargas() {
  main.innerHTML = `<h2>Recargas importadas de la planilla</h2>
  <div class="card"><div class="row">
    <label>Desde<input type="date" id="d" value="${CFG.config.fecha_inicio}"></label>
    <label>Hasta<input type="date" id="h"></label>
    <button id="ver" class="sec">Ver</button>
    <button id="sync">Sincronizar planilla ahora</button>
    <span class="muted">Última sincronización: ${CFG.config.ultima_sincronizacion ? new Date(CFG.config.ultima_sincronizacion).toLocaleString('es-AR') : 'nunca'}</span>
  </div><div id="syncres"></div></div>
  <div id="lista" class="card"></div>`;
  const cargar = async () => {
    const q = new URLSearchParams({ desde: $('#d').value || '', hasta: $('#h').value || '' });
    const rs = await api('/api/recargas?' + q);
    const chip = (p) => {
      let cls = 'pend'; let t = 'pendiente';
      if (p.liquidacion_id) { cls = 'liq'; t = `recibo ${p.recibo_numero}`; } else if (p.pagado_externo) { cls = 'ext'; t = 'pagado (planilla)'; }
      if (!p.empleado) { cls = 'err'; t = 'sin vincular'; } else if (!p.condicion) { cls = 'err'; t = 'sin condición'; }
      return `<div>${p.rol === 'CHOFER' ? '🚚' : '👤'} ${esc(p.nombre)} <span class="chip ${cls}">${t}</span></div>`;
    };
    $('#lista').innerHTML = `<p class="muted">${rs.length} recargas</p><div class="scroll"><table><thead><tr><th>Fecha</th><th>Fila</th><th>Camión</th><th>Sucursal</th><th>Personas</th><th>Estado planilla</th><th>Observaciones</th></tr></thead><tbody>
      ${rs.map((r) => `<tr class="${r.eliminada_en_planilla ? 'anulado' : ''}"><td>${fecha(r.fecha)}</td><td>${r.fila}</td><td>${esc(r.camion)}</td><td>${esc(sucNombre(r.sucursal_id))}</td>
      <td>${(r.personas || []).map(chip).join('')}</td><td>${esc(r.estado_planilla)}</td><td class="muted">${esc(r.observaciones)}</td></tr>`).join('')}
    </tbody></table></div>`;
  };
  $('#ver').onclick = tryRun(cargar);
  $('#sync').onclick = tryRun(async () => {
    const r = await api('/api/sincronizar', { method: 'POST', body: {} });
    $('#syncres').innerHTML = `<p>Leídas ${r.leidas} filas · desde inicio: ${r.consideradas} · nuevas ${r.nuevas} · actualizadas ${r.actualizadas} · borradas ${r.eliminadas}</p>
      ${r.conflictos.length ? `<div class="avisos"><ul>${r.conflictos.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}`;
    CFG = await api('/api/config');
    await cargar();
  });
  await cargar();
}

// ================= Recibos =================
async function vRecibos() {
  const hoy = CFG.hoy;
  main.innerHTML = `<h2>Recibos emitidos</h2>
  <div class="card"><div class="row">
    <label>Desde<input type="date" id="d" value="${hoy.slice(0, 8)}01"></label>
    <label>Hasta<input type="date" id="h" value="${hoy}"></label>
    <label>Tipo<select id="t"><option value="">Todos</option><option value="RECARGAS">Recargas</option><option value="OTRO">Otros conceptos</option></select></label>
    <button id="ver" class="sec">Buscar</button>
    <button id="imp">Imprimir seleccionados</button>
    <label style="flex-direction:row;align-items:center"><input type="checkbox" id="dup"> con duplicado</label>
  </div></div><div id="lista" class="card"></div>`;
  const cargar = async () => {
    const q = new URLSearchParams({ desde: $('#d').value, hasta: $('#h').value, tipo: $('#t').value });
    const rs = await api('/api/recibos?' + q);
    $('#lista').innerHTML = `<div class="scroll"><table><thead><tr><th><input type="checkbox" id="all"></th><th>Nº</th><th>Fecha</th><th>Empleado</th><th>Sucursal</th><th>Concepto</th><th class="n">Importe</th><th></th></tr></thead><tbody>
    ${rs.map((r) => `<tr class="${r.anulado ? 'anulado' : ''}"><td><input type="checkbox" class="sel" value="${r.id}"></td><td>${r.numero}</td><td>${fecha(r.fecha)}</td>
      <td>${esc(r.empleado)} <span class="muted">${esc(r.legajo ?? '')}</span></td><td>${esc(r.sucursal)}</td>
      <td>${esc(r.concepto)}<div class="muted">${esc(r.detalle)}</div></td><td class="n">${money(r.importe)}</td>
      <td><button class="chico sec" data-imp="${r.id}">Imprimir</button>
      ${!r.anulado && r.tipo === 'OTRO' && !r.liquidacion_id ? `<button class="chico peligro" data-anu="${r.id}">Anular</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
    $('#all').onchange = (e) => $$('.sel').forEach((c) => { c.checked = e.target.checked; });
    $$('[data-imp]').forEach((b) => { b.onclick = () => abrir(`/imprimir/recibos?ids=${b.dataset.imp}${$('#dup').checked ? '&copias=2' : ''}`); });
    $$('[data-anu]').forEach((b) => {
      b.onclick = tryRun(async () => {
        if (!window.confirm('¿Anular este recibo?')) return;
        await api(`/api/recibos/${b.dataset.anu}/anular`, { method: 'POST', body: {} });
        toast('Recibo anulado'); await cargar();
      });
    });
  };
  $('#ver').onclick = tryRun(cargar);
  $('#imp').onclick = () => {
    const ids = $$('.sel').filter((c) => c.checked).map((c) => c.value);
    if (!ids.length) return toast('Seleccioná al menos un recibo', true);
    abrir(`/imprimir/recibos?ids=${ids.join(',')}${$('#dup').checked ? '&copias=2' : ''}`);
  };
  await cargar();
}

// ================= Otros conceptos =================
async function vDirectos() {
  const emps = (await api('/api/empleados')).filter((e) => e.activo);
  main.innerHTML = `<h2>Recibos por otros conceptos</h2>
  <div class="card">
    <div class="row">
      <label>Fecha<input type="date" id="f" value="${CFG.hoy}"></label>
      <label>Sucursal (emisor)<select id="s">${CFG.sucursales.map((s) => `<option value="${s.id}">${esc(s.nombre)} — ${esc(s.emisor)}</option>`).join('')}</select></label>
      <label style="flex:1;min-width:260px">Concepto<input id="c" placeholder="Ej.: Adelanto, Viático, Premio, Horas extra…"></label>
    </div>
    <div class="row" style="margin-top:8px">
      <label style="flex:1">Detalle (opcional, para todos)<input id="det" placeholder="Ej.: corresponde a 27/07 1/2 día, 28, 29, 30 jornada completa"></label>
      <label>Importe para todos<input type="number" id="imp" step="0.01" min="0" style="width:140px"></label>
      <button class="sec" id="aplicar">Aplicar a seleccionados</button>
    </div>
  </div>
  <div class="card">
    <div class="row"><input id="buscar" placeholder="Buscar empleado…" style="width:260px">
      <button class="sec chico" id="todos">Seleccionar todos (visibles)</button>
      <button class="sec chico" id="ninguno">Ninguno</button>
      <span class="muted" id="cuenta"></span></div>
    <div class="scroll" style="margin-top:8px"><table><thead><tr><th></th><th>Legajo</th><th>Empleado</th><th>Puesto</th><th class="n">Importe</th><th>Detalle particular (opcional)</th></tr></thead><tbody>
      ${emps.map((e) => `<tr data-n="${esc(e.nombre.toLowerCase())}"><td><input type="checkbox" class="sel" value="${e.id}"></td><td>${esc(e.legajo ?? '—')}</td><td>${esc(e.nombre)}</td><td>${esc(puestoTexto(e.puesto))}${e.extras_autorizado?'<div class="chip">Extras autorizadas por excepción</div>':''}</td>
      <td class="n"><input type="number" class="imp" step="0.01" min="0" style="width:130px"></td><td><input class="det" style="width:100%"></td></tr>`).join('')}
    </tbody></table></div>
    <p><button id="crear">Generar recibos</button></p>
  </div>`;
  const cuenta = () => {
    const sel = $$('.sel').filter((c) => c.checked);
    const tot = sel.reduce((s, c) => s + Number(c.closest('tr').querySelector('.imp').value || 0), 0);
    $('#cuenta').textContent = `${sel.length} seleccionado(s) · Total ${money(tot)}`;
  };
  main.addEventListener('input', cuenta); main.addEventListener('change', cuenta);
  $('#buscar').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('tbody tr').forEach((tr) => { tr.style.display = tr.dataset.n.includes(q) ? '' : 'none'; }); };
  $('#todos').onclick = () => { $$('tbody tr').filter((tr) => tr.style.display !== 'none').forEach((tr) => { tr.querySelector('.sel').checked = true; }); cuenta(); };
  $('#ninguno').onclick = () => { $$('.sel').forEach((c) => { c.checked = false; }); cuenta(); };
  $('#aplicar').onclick = () => { $$('.sel').filter((c) => c.checked).forEach((c) => { c.closest('tr').querySelector('.imp').value = $('#imp').value; }); cuenta(); };
  $('#crear').onclick = tryRun(async () => {
    const items = $$('.sel').filter((c) => c.checked).map((c) => {
      const tr = c.closest('tr');
      return { empleado_id: Number(c.value), importe: Number(tr.querySelector('.imp').value), detalle: tr.querySelector('.det').value };
    });
    if (!items.length) throw new Error('Seleccioná al menos un empleado');
    if (items.some((i) => !(i.importe > 0))) throw new Error('Falta el importe de algún empleado seleccionado');
    const tot = items.reduce((s, i) => s + i.importe, 0);
    if (!window.confirm(`¿Generar ${items.length} recibo(s) por ${money(tot)}?`)) return;
    const r = await api('/api/recibos', { body: { fecha: $('#f').value, sucursal_id: Number($('#s').value), concepto: $('#c').value, detalle: $('#det').value, items } });
    toast(`${r.recibos.length} recibo(s) generados`);
    abrir(`/imprimir/recibos?ids=${r.recibos.map((x) => x.id).join(',')}`);
    $$('.sel').forEach((c) => { c.checked = false; }); cuenta();
  });
  cuenta();
}

// ================= Informe mensual =================
async function vInforme() {
  const moneyEntero = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 });
  const [y, m] = CFG.hoy.split('-').map(Number);
  main.innerHTML = `<h2>Informe mensual de recargas</h2>
  <div class="card"><div class="row">
    <label>Mes<select id="m">${MESES.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>Año<input type="number" id="y" value="${y}" style="width:90px"></label>
    <label>VALIDAS<select id="ivalidas"><option value="AMBOS">Ambos</option><option value="R">R — Real</option><option value="S">S — Simulado</option></select></label>
    <button id="ver" class="sec">Ver</button><button id="imp">Imprimir / PDF</button>
  </div></div><div id="inf" class="card"></div>`;
  const ver = async () => {
    const inf = await api(`/api/informe?anio=${$('#y').value}&mes=${$('#m').value}&validas=${$('#ivalidas').value}`);
    const t = inf.totales;
    $('#inf').innerHTML = `
    <p>VALIDAS: <strong>${({R:'R — Real',S:'S — Simulado',AMBOS:'Ambos'})[inf.validas]}</strong>. Ambos incluye registros sin clasificación. Sincronizá la planilla para actualizar VALIDAS.</p>
    <p class="muted">Cada fila vigente de la planilla cuenta como una salida, sin multiplicar por sus tripulantes. El conteo respeta el mes y VALIDAS seleccionados.</p>
    <div class="kpis informe-kpis"><div><span>Salidas de camiones</span><b class="big">${t.salidas_camiones}</b></div><div><span>Total de recargas</span><b class="big">${Number(t.cant_chofer) + Number(t.cant_ayudante)}</b></div><div><span>Recargas chofer</span><b class="big">${t.cant_chofer}</b></div><div><span>Recargas ayudantes</span><b class="big">${t.cant_ayudante}</b></div>
    <div><span>Total chofer</span><b>${moneyEntero(t.total_chofer)}</b></div><div><span>Total ayudantes</span><b>${moneyEntero(t.total_ayudante)}</b></div>
    <div><span>TOTAL GENERAL</span><b class="big">${moneyEntero(t.total)}</b></div><div><span>Pendiente</span><b>${moneyEntero(t.pendiente)}</b></div></div>
    ${inf.sin_vincular.length ? `<div class="avisos">Sin vincular (no suman): ${inf.sin_vincular.map((s) => `${esc(s.nombre)} (${s.cant})`).join(', ')}</div>` : ''}
    <div class="scroll" style="margin-top:10px"><table><thead><tr><th>Legajo</th><th>Categ.</th><th>Apellido y nombre</th><th>P/T</th><th class="c">Rec. chofer</th><th class="c">Rec. ayudante</th><th class="n">Total</th><th class="n">Liquidado</th><th class="n">Pendiente</th></tr></thead><tbody>
    ${inf.filas.map((f) => `<tr><td>${esc(f.legajo ?? '')}</td><td>${esc(puestoTexto(f.puesto))}</td><td>${esc(f.nombre)}</td><td>${f.condicion ? (f.condicion === 'FIJO' ? 'P' : 'T') : '?'}</td>
      <td class="c">${f.cant_chofer || ''}</td><td class="c">${f.cant_ayudante || ''}</td><td class="n">${moneyEntero(f.total)}</td><td class="n">${moneyEntero(f.liquidado + f.pagado_planilla)}</td><td class="n">${f.pendiente ? moneyEntero(f.pendiente) : ''}</td></tr>`).join('')}
    <tr class="total"><td colspan="4">TOTAL</td><td class="c">${t.cant_chofer}</td><td class="c">${t.cant_ayudante}</td><td class="n">${moneyEntero(t.total)}</td><td class="n">${moneyEntero(t.liquidado + t.pagado_planilla)}</td><td class="n">${moneyEntero(t.pendiente)}</td></tr>
    </tbody></table></div>`;
  };
  $('#ver').onclick = tryRun(ver);
  $('#ivalidas').onchange = tryRun(ver);
  $('#imp').onclick = () => abrir(`/imprimir/informe?anio=${$('#y').value}&mes=${$('#m').value}&validas=${$('#ivalidas').value}`);
  await ver();
}

function compararRecargas(inf, base, comparado, mes = 0) {
  const indices = (anio) => inf.periodos.map((p,i)=>p.anio===anio && (!mes || p.mes===mes)?i:-1).filter((i)=>i>=0);
  const a=indices(base), b=indices(comparado);
  const sumar=(valores,ids)=>ids.reduce((s,i)=>s+Number(valores[i] || 0),0);
  const diferencia=(anterior,actual)=>({base:anterior,comparado:actual,diferencia:actual-anterior,porcentaje:anterior?(actual-anterior)*100/anterior:null});
  return {
    filas:inf.filas.map((f)=>({...f,...diferencia(sumar(f.meses,a),sumar(f.meses,b))})),
    total:diferencia(sumar(inf.totales.meses,a),sumar(inf.totales.meses,b)),
    meses:Array.from({length:12},(_,i)=>{
      const obtener=(anio)=>inf.periodos.findIndex((p)=>p.anio===anio && p.mes===i+1);
      return diferencia(Number(inf.totales.meses[obtener(base)] || 0),Number(inf.totales.meses[obtener(comparado)] || 0));
    }),
  };
}
async function vRecargasAnuales() {
  const anio = Math.max(2026, Number(CFG.hoy.slice(0, 4)));
  main.innerHTML = `<h2>Recargas mensuales por año</h2>
    <div class="card"><div class="row">
      <label>Año base<input type="number" id="anual-base" min="2025" max="2100" step="1" value="${anio-1}"></label>
      <label>Año a comparar<input type="number" id="anual-anio" min="2025" max="2100" step="1" value="${anio}"></label>
      <label>Comparación por empleado<select id="anual-mes"><option value="0">Año completo</option>${MESES.map((m,i)=>`<option value="${i+1}">${m}</option>`).join('')}</select></label>
      <label>Sucursal<select id="anual-sucursal"><option value="">Todas las sucursales</option>${CFG.sucursales.map((s) => `<option value="${esc(s.id)}">${esc(s.nombre)}</option>`).join('')}</select></label>
      <label>VALIDAS<select id="anual-validas"><option value="AMBOS">Ambos</option><option value="R">R — Real</option><option value="S">S — Simulado</option></select></label>
      <button id="anual-ver" class="sec">Ver</button>
      <button id="anual-sync" class="sec">Actualizar historial desde planilla</button>
    </div></div><div id="anual-resultado" class="card" aria-live="polite"></div>`;
  let solicitud = 0;
  const ver = async () => {
    const actual = ++solicitud;
    const y = Number($('#anual-anio').value);
    const base = Number($('#anual-base').value), mesComparado=Number($('#anual-mes').value);
    const validas = $('#anual-validas').value;
    const sucursal = $('#anual-sucursal').value;
    const resultado = $('#anual-resultado');
    resultado.textContent = 'Cargando…';
    try {
      if ([y,base].some((n)=>!Number.isInteger(n) || n<2025 || n>2100)) throw new Error('Ingresá años entre 2025 y 2100');
      const inf = await api(`/api/recargas-anuales?anio=${Math.max(y,base)}&validas=${validas}&sucursal_id=${encodeURIComponent(sucursal)}`);
      if (actual !== solicitud) return;
      const comparacion=compararRecargas(inf,base,y,mesComparado);
      const signo=(n)=>`${n>0?'+':''}${n}`;
      const porcentaje=(n)=>n===null?'—':`${n>0?'+':''}${n.toLocaleString('es-AR',{maximumFractionDigits:1})}%`;
      const valores=(r)=>`<td class="n">${r.base}</td><td class="n">${r.comparado}</td><td class="n">${signo(r.diferencia)}</td><td class="n">${porcentaje(r.porcentaje)}</td>`;
      resultado.innerHTML = `<h3>Comparación ${base} vs. ${y}</h3>
        <p><strong>Sucursal: ${inf.sucursal_id == null ? 'Todas las sucursales' : esc(sucNombre(inf.sucursal_id))}</strong></p>
        <p class="muted">Recargas por fecha de realización, pagadas y pendientes, desde el 01/01/2025. Incluye choferes, ayudantes y personal de otros puestos con recargas. Se excluyen registros eliminados y personas sin vincular. Los años en curso y meses futuros pueden estar incompletos; un cero indica que no hay registros cargados para ese filtro. Usá «Actualizar historial desde planilla» para traer el historial disponible.</p>
        <h3>Totales por mes: mismo mes de ambos años</h3>
        <div class="scroll"><table><thead><tr><th>Mes</th><th class="n">${base}</th><th class="n">${y}</th><th class="n">Diferencia</th><th class="n">Variación</th></tr></thead><tbody>${comparacion.meses.map((r,i)=>`<tr><th scope="row">${MESES[i]}</th>${valores(r)}</tr>`).join('')}</tbody></table></div>
        <h3>Por empleado · ${mesComparado?MESES[mesComparado-1]:'Año completo'}</h3>
        <div class="scroll"><table><thead><tr><th>Legajo</th><th>Empleado</th><th>Puesto</th><th class="n">${base}</th><th class="n">${y}</th><th class="n">Diferencia</th><th class="n">Variación</th></tr></thead><tbody>${comparacion.filas.map((f)=>`<tr><td>${esc(f.legajo ?? '')}</td><th scope="row">${esc(f.nombre)}</th><td>${esc(puestoTexto(f.puesto))}</td>${valores(f)}</tr>`).join('')}</tbody><tfoot><tr class="total"><th colspan="3" scope="row">TOTAL</th>${valores(comparacion.total)}</tr></tfoot></table></div>
        <p class="muted">La variación porcentual se muestra como — cuando el año base tiene cero recargas.</p>
        <h3>Detalle mensual desde ENE25 hasta DIC${String(inf.anio).slice(-2)}</h3>
        ${inf.filas.length ? `<div class="scroll"><table class="recargas-anuales"><thead><tr><th scope="col">Legajo</th><th scope="col">Empleado</th><th scope="col">Puesto</th>${inf.periodos.map((p) => `<th scope="col" class="c">${MESES[p.mes - 1].slice(0, 3).toUpperCase()}${String(p.anio).slice(-2)}</th>`).join('')}<th scope="col" class="c">Total acumulado</th></tr></thead>
        <tbody>${inf.filas.map((f) => `<tr><td>${esc(f.legajo ?? '')}</td><th scope="row">${esc(f.nombre)}</th><td>${esc(puestoTexto(f.puesto))}</td>${f.meses.map((n) => `<td class="c">${n}</td>`).join('')}<td class="c"><b>${f.total}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr class="total"><th scope="row" colspan="3">TOTAL</th>${inf.totales.meses.map((n) => `<td class="c">${n}</td>`).join('')}<td class="c">${inf.totales.total}</td></tr></tfoot></table></div>` : '<p>No hay empleados logísticos registrados.</p>'}`;
    } catch (e) {
      if (actual !== solicitud || e.vistaDescartada) return;
      resultado.textContent = e.message;
      throw e;
    }
  };
  $('#anual-ver').onclick = tryRun(ver);
  $('#anual-anio').onchange = tryRun(ver);
  $('#anual-base').onchange = tryRun(ver);
  $('#anual-mes').onchange = tryRun(ver);
  $('#anual-validas').onchange = tryRun(ver);
  $('#anual-sucursal').onchange = tryRun(ver);
  $('#anual-sync').onclick=tryRun(async()=>{
    const boton=$('#anual-sync');boton.disabled=true;
    try {
      const r=await api('/api/sincronizar',{method:'POST'});
      toast(`Historial actualizado: ${r.consideradas} recargas consideradas, ${r.nuevas} nuevas`);
      await ver();
    } finally {boton.disabled=false;}
  });
  await ver();
}

// ================= Empleados =================
async function vEmpleados() {
  const [emps, sinv] = await Promise.all([api('/api/empleados'), api('/api/sin-vincular')]);
  const opts = emps.map((e) => `<option value="${e.id}">${esc(e.nombre)}${e.legajo ? ' (' + e.legajo + ')' : ''}</option>`).join('');
  main.innerHTML = `<h2>Empleados</h2>
  <div class="card"><h3 style="margin-top:0">Recargas para personal de otros sectores</h3>
    <p>Podés agregar personal de Ventas u otros sectores conservando su puesto real. Completá su condición Permanente/Temporario y el nombre con el que aparece en la planilla de reparto, o vinculalo desde los nombres sin vincular. La recarga se calcula como chofer o ayudante según la salida registrada en la planilla.</p>
    <button id="nuevo-otro-sector" class="sec">Agregar personal de otro sector</button>
  </div>
  <div class="card"><h3 style="margin-top:0">Importar Operaciones y Almacén</h3>
    <p class="muted">Seleccioná el Excel (.xlsx) de Fichaya o un JSON preparado. Solo se importan Operaciones y Almacén. Se agregan los faltantes y se completan legajos, conservando los datos de empleados existentes. En Excel, activo/eventual se consideran activos e inactivo/suspendido, inactivos.</p>
    <div class="row"><input type="file" id="importar-archivo" accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><button id="importar-empleados" class="sec">Importar empleados</button></div>
    <p id="importar-resultado" role="status"></p>
  </div>
  ${sinv.length ? `<div class="card"><h3 style="margin-top:0">Nombres de la planilla sin vincular</h3>
    <p class="muted">Elegí a qué empleado corresponde cada nombre. Se guarda como alias y se usa en todas las recargas.</p>
    <table><thead><tr><th>Nombre en planilla</th><th class="c">Recargas</th><th>Fechas</th><th>Vincular a</th></tr></thead><tbody>
    ${sinv.map((s, i) => `<tr><td><b>${esc(s.nombre)}</b></td><td class="c">${s.cant}</td><td>${fecha(s.desde)} – ${fecha(s.hasta)}</td>
    <td><select id="v${i}"><option value="">— elegir —</option>${opts}</select> <button class="chico" data-vin="${i}" data-nombre="${esc(s.nombre)}">Vincular</button></td></tr>`).join('')}
    </tbody></table></div>` : ''}
  <div class="card"><h3 style="margin-top:0" id="ftit">Nuevo empleado</h3><p class="muted"><strong>Horas extras:</strong> Gerente, operarios de almacén, analista de logística, supervisor de almacén y jefe de almacén cobran por puesto. Para otra persona, marcá la autorización excepcional y cargá en Tarifas el importe mensual de su puesto. Desmarcarla vuelve a aplicar la regla por puesto.</p>
    <div class="row">
      <input type="hidden" id="eid">
      <label>Legajo<input type="number" id="leg" style="width:90px"></label>
      <label style="min-width:260px">Apellido, Nombre<input id="nom"></label>
      <label>Sector<select id="emp-sector"><option value="">Sin definir</option><option value="ALMACEN">Almacén</option><option value="OPERACIONES">Operaciones</option><option value="LOGISTICA">Logística</option><option value="VENTAS">Ventas</option><option value="OTROS">Otros sectores</option></select></label>
      <label>Puesto<input id="pue" list="puestos" maxlength="100" placeholder="Elegir o escribir puesto"><datalist id="puestos">${[...new Set(['CHOFER', 'AYUDANTE', ...emps.map((e) => e.puesto)])].sort().map((p) => `<option value="${esc(p)}"></option>`).join('')}</datalist></label>
      <label>Condición<select id="con"><option value="">— sin dato —</option><option value="FIJO">Permanente</option><option value="TEMPORARIO">Temporario</option></select></label>
      <label style="flex:1;min-width:240px">Nombres en planilla (separados por coma)<input id="ali"></label>
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" id="act" checked> Activo</label>
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" id="emp-extras"> Autorizar horas extras por excepción</label>
      <button id="guardar">Guardar</button><button class="sec" id="nuevo">Limpiar</button>
    </div></div>
  <div class="card"><div class="scroll"><table><thead><tr><th>Legajo</th><th>Nombre</th><th>Puesto</th><th>Condición</th><th>Nombres en planilla</th><th class="c">Recargas</th><th></th></tr></thead><tbody>
  ${emps.map((e) => `<tr class="${e.activo ? '' : 'anulado'}"><td>${esc(e.legajo ?? '—')}</td><td>${esc(e.nombre)}</td><td>${esc(puestoTexto(e.puesto))}${e.extras_autorizado?'<div class="chip">Extras autorizadas por excepción</div>':''}</td>
    <td>${e.condicion ? (e.condicion === 'FIJO' ? 'Permanente' : 'Temporario') : '<span class="chip err">falta</span>'}</td><td class="muted">${esc((e.alias || []).join(', '))}</td><td class="c">${e.recargas}</td>
    <td><button class="chico sec" data-ed="${e.id}">Editar</button> ${e.recargas ? '' : `<button class="chico peligro" data-del="${e.id}">Borrar</button>`}</td></tr>`).join('')}
  </tbody></table></div></div>`;
  const limpiar = () => { ['eid', 'leg', 'nom', 'ali'].forEach((k) => { $('#' + k).value = ''; }); $('#con').value = ''; $('#pue').value = 'CHOFER'; $('#act').checked = true; $('#emp-extras').checked = false; $('#emp-sector').value = ''; $('#ftit').textContent = 'Nuevo empleado'; };
  $('#nuevo').onclick = limpiar;
  $('#nuevo-otro-sector').onclick = () => {
    limpiar();
    $('#emp-sector').value = 'OTROS';
    $('#pue').value = '';
    $('#ftit').textContent = 'Nuevo empleado de otro sector';
    $('#ftit').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#nom').focus({ preventScroll: true });
  };
  $('#importar-empleados').onclick = tryRun(async () => {
    const archivo = $('#importar-archivo').files[0];
    if (!archivo) throw new Error('Seleccioná un Excel (.xlsx) de Fichaya o un JSON');
    const excel = /\.xlsx$/i.test(archivo.name);
    if (!excel && !/\.json$/i.test(archivo.name)) throw new Error('Formato no admitido: usá .xlsx o .json');
    if (archivo.size > (excel ? 5 * 1024 * 1024 : 900000)) throw new Error('El archivo es demasiado grande');
    const b = $('#importar-empleados'); b.disabled = true;
    try {
      let empleados, excluidos = 0;
      if (excel) {
        const lectura = await api('/api/empleados/leer-excel', {
          method: 'POST', rawBody: archivo,
          headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        });
        empleados = lectura.empleados; excluidos = lectura.excluidos;
      } else {
        try { empleados = JSON.parse(await archivo.text()); } catch { throw new Error('El archivo no es un JSON válido'); }
      }
      if (!Array.isArray(empleados) || !empleados.length) throw new Error('El archivo no contiene empleados de Operaciones y Almacén');
      if (!window.confirm(`¿Importar ${empleados.length} empleados de Operaciones y Almacén? Se conservarán los registros existentes.${excluidos ? ` Se excluyen ${excluidos} empleados de otros sectores.` : ''}`)) return;
      const r = await api('/api/empleados/importar', { body: { empleados } });
      await vEmpleados();
      $('#importar-resultado').textContent = r.omitida ? 'Esta importación ya fue realizada.' :
        `${r.agregados} empleados agregados · ${r.legajos_completados} legajos completados · ${r.existentes} ya existentes.${r.conflictos.length ? ' Revisar legajos con coincidencias ambiguas: ' + r.conflictos.join(', ') : ''}`;
    } finally { b.disabled = false; }
  });
  $$('[data-ed]').forEach((b) => {
    b.onclick = () => {
      const e = emps.find((x) => x.id === Number(b.dataset.ed));
      $('#eid').value = e.id; $('#leg').value = e.legajo ?? ''; $('#nom').value = e.nombre; $('#pue').value = e.puesto; $('#emp-sector').value = e.sector || '';
      $('#con').value = e.condicion || ''; $('#ali').value = (e.alias || []).join(', '); $('#act').checked = e.activo; $('#emp-extras').checked = e.extras_autorizado === true;
      $('#ftit').textContent = `Editando: ${e.nombre}`; window.scrollTo(0, 0);
    };
  });
  $$('[data-del]').forEach((b) => {
    b.onclick = tryRun(async () => {
      if (!window.confirm('¿Borrar el empleado?')) return;
      await api(`/api/empleados/${b.dataset.del}`, { method: 'DELETE' }); toast('Borrado'); await vEmpleados();
    });
  });
  $('#guardar').onclick = tryRun(async () => {
    const body = { legajo: $('#leg').value, nombre: $('#nom').value, puesto: $('#pue').value, sector: $('#emp-sector').value, extras_autorizado: $('#emp-extras').checked, condicion: $('#con').value || null, alias: $('#ali').value, activo: $('#act').checked };
    const id = $('#eid').value;
    await api(id ? `/api/empleados/${id}` : '/api/empleados', { method: id ? 'PUT' : 'POST', body });
    toast('Empleado guardado'); await vEmpleados();
  });
  $$('[data-vin]').forEach((b) => {
    b.onclick = tryRun(async () => {
      const id = $('#v' + b.dataset.vin).value;
      if (!id) throw new Error('Elegí el empleado');
      const r = await api(`/api/empleados/${id}/alias`, { body: { alias: b.dataset.nombre } });
      toast(`Vinculado (${r.cambios} recargas actualizadas)`); await vEmpleados();
    });
  });
}

// ================= Tarifas =================
function cabeceraTarifas(tipo) {
  return `<h2>Tarifas</h2><div class="tarifas-selector" role="navigation" aria-label="Tipo de tarifas">
    <a href="#tarifas" ${tipo==='recargas'?'aria-current="page"':''}>Recargas</a>
    <a href="#tarifas-extras" ${tipo==='extras'?'aria-current="page"':''}>Horas extras por puesto</a>
  </div>`;
}
async function vTarifas() {
  const ts = await api('/api/tarifas');
  const [y, m] = CFG.hoy.split('-').map(Number);
  main.innerHTML = `${cabeceraTarifas('recargas')}<h3>Tarifas de las recargas</h3>
  <div class="card"><h3 style="margin-top:0" id="ttit">Nueva tarifa</h3><div class="row">
    <input type="hidden" id="tid">
    <label>Mes<select id="tm">${MESES.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>Año<input type="number" id="ty" value="${y}" style="width:90px"></label>
    <label>Tipo<select id="tr"><option value="CHOFER">Chofer</option><option value="AYUDANTE">Ayudante</option></select></label>
    <label>Estado<select id="tc"><option value="FIJO">Permanente</option><option value="TEMPORARIO">Temporario</option></select></label>
    <label>Importe<input type="number" id="ti" step="0.01" min="0" style="width:140px"></label>
    <button id="tg">Guardar</button><button class="sec" id="tl">Limpiar</button>
  </div>
  <p class="muted">Cada recarga se paga con la tarifa del mes en que se hizo. Si un mes no tiene tarifas cargadas, se usa la última anterior (y se avisa).</p></div>
  <div class="card"><div class="row">
    <b>Copiar tarifas de un mes a otro:</b>
    <label>De (mes/año)<span><input type="number" id="cm1" min="1" max="12" style="width:60px"> / <input type="number" id="cy1" style="width:80px"></span></label>
    <label>A (mes/año)<span><input type="number" id="cm2" min="1" max="12" style="width:60px"> / <input type="number" id="cy2" style="width:80px"></span></label>
    <button class="sec" id="cop">Copiar</button></div></div>
  <div class="card"><table><thead><tr><th>Período</th><th>Tipo</th><th>Estado</th><th class="n">Importe</th><th></th></tr></thead><tbody>
  ${ts.map((t) => `<tr><td>${MESES[t.mes - 1]} ${t.anio}</td><td>${t.rol === 'CHOFER' ? 'Chofer' : 'Ayudante'}</td><td>${t.condicion === 'FIJO' ? 'Permanente' : 'Temporario'}</td><td class="n">${money(t.importe)}</td>
    <td><button class="chico sec" data-ed="${t.id}">Editar</button> <button class="chico peligro" data-del="${t.id}">Borrar</button></td></tr>`).join('')}
  </tbody></table></div>`;
  $('#tl').onclick = () => vTarifas();
  $$('[data-ed]').forEach((b) => {
    b.onclick = () => {
      const t = ts.find((x) => x.id === Number(b.dataset.ed));
      $('#tid').value = t.id; $('#tm').value = t.mes; $('#ty').value = t.anio; $('#tr').value = t.rol; $('#tc').value = t.condicion; $('#ti').value = t.importe;
      $('#ttit').textContent = 'Editando tarifa'; window.scrollTo(0, 0);
    };
  });
  $$('[data-del]').forEach((b) => {
    b.onclick = tryRun(async () => {
      if (!window.confirm('¿Borrar esta tarifa?')) return;
      await api(`/api/tarifas/${b.dataset.del}`, { method: 'DELETE' }); toast('Tarifa borrada'); await vTarifas();
    });
  });
  $('#tg').onclick = tryRun(async () => {
    const body = { mes: $('#tm').value, anio: $('#ty').value, rol: $('#tr').value, condicion: $('#tc').value, importe: $('#ti').value };
    if ($('#ti').value === '') throw new Error('Falta el importe');
    const id = $('#tid').value;
    await api(id ? `/api/tarifas/${id}` : '/api/tarifas', { method: id ? 'PUT' : 'POST', body });
    toast('Tarifa guardada'); await vTarifas();
  });
  $('#cop').onclick = tryRun(async () => {
    const r = await api('/api/tarifas/copiar', { body: { de_mes: $('#cm1').value, de_anio: $('#cy1').value, a_mes: $('#cm2').value, a_anio: $('#cy2').value } });
    toast(`${r.copiadas} tarifas copiadas`); await vTarifas();
  });
}

// ================= Configuración =================
async function vConfig() {
  CFG = await api('/api/config');
  const c = CFG.config;
  main.innerHTML = `<h2>Configuración</h2>
  <div class="card"><div class="row">
    <label>Liquidar recargas desde<input type="date" id="fi" value="${c.fecha_inicio}"></label>
    <label>Próximo número de recibo<input type="number" id="pr" value="${c.proximo_recibo}" style="width:110px"></label>
    <label style="min-width:260px">Concepto de recibos de recargas<input id="cr" value="${esc(c.concepto_recargas)}"></label>
    <label>Sucursal si la fila no tiene<select id="sd">${CFG.sucursales.map((s) => `<option value="${s.id}" ${String(s.id) === c.sucursal_por_defecto ? 'selected' : ''}>${esc(s.nombre)}</option>`).join('')}</select></label>
  </div><div class="row" style="margin-top:8px">
    <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="rp" ${c.respetar_pagado_planilla === 'true' ? 'checked' : ''}> Si la planilla dice "Pagado", no volver a liquidar esa recarga</label>
    <label style="flex:1">Textos a ignorar en columnas de personas (separados por coma)<input id="ni" value="${esc(c.nombres_ignorados)}"></label>
    <button id="gc">Guardar</button></div></div>
  <div class="card"><h3 style="margin-top:0">Sucursales / emisor del recibo</h3>
    <table><thead><tr><th>Id (planilla)</th><th>Nombre</th><th>"Recibí de"</th><th></th></tr></thead><tbody>
    ${CFG.sucursales.map((s) => `<tr><td>${s.id}</td><td><input id="sn${s.id}" value="${esc(s.nombre)}"></td><td><input id="se${s.id}" value="${esc(s.emisor)}" style="width:320px"></td><td><button class="chico" data-s="${s.id}">Guardar</button></td></tr>`).join('')}
    </tbody></table></div>`;
  $('#gc').onclick = tryRun(async () => {
    await api('/api/config', { method: 'PUT', body: { fecha_inicio: $('#fi').value, proximo_recibo: $('#pr').value, concepto_recargas: $('#cr').value, sucursal_por_defecto: $('#sd').value, respetar_pagado_planilla: $('#rp').checked ? 'true' : 'false', nombres_ignorados: $('#ni').value } });
    toast('Configuración guardada'); CFG = await api('/api/config');
  });
  $$('[data-s]').forEach((b) => {
    b.onclick = tryRun(async () => {
      const id = b.dataset.s;
      await api(`/api/sucursales/${id}`, { method: 'PUT', body: { nombre: $('#sn' + id).value, emisor: $('#se' + id).value } });
      toast('Sucursal guardada'); CFG = await api('/api/config');
    });
  });
}

// ================= Router =================
const VISTAS = { 'tarifas-extras': vTarifasExtras, 'recargas-anuales': vRecargasAnuales, 'horas-extras': vFichaya, 'horas-manuales': vHorasExtras, liquidacion: vLiquidacion, recargas: vRecargas, recibos: vRecibos, otros: vOtros, directos: vDirectos, informe: vInforme, empleados: vEmpleados, tarifas: vTarifas, anotaciones: vAnotaciones, config: vConfig };
async function route() {
  vistaActual++;
  const k = (location.hash || '#liquidacion').slice(1);
  const solapa = k === 'tarifas-extras' ? 'tarifas' : k;
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + solapa));
  try {
    if (!CFG) CFG = await api('/api/config');
    await (VISTAS[k] || vLiquidacion)();
  } catch (e) { mostrarError(e); }
}
window.addEventListener('hashchange', route);
route();
