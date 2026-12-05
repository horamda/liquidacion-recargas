/* global api, main, CFG, $, $$, esc, fecha, toast, tryRun */
async function vAnotaciones() {
  const categorias = { GENERAL: 'General', EMPLEADOS: 'Empleados', SINDICATO: 'Sindicato', TARIFAS: 'Tarifas' };
  const opciones = Object.entries(categorias).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  main.innerHTML = `<h2>Anotaciones y observaciones</h2>
    <form class="card" id="nota-form"><h3 id="nota-encabezado" style="margin-top:0">Nueva anotación</h3><input type="hidden" id="nota-id">
      <div class="row"><label>Fecha<input required type="date" id="nota-fecha" value="${CFG.hoy}"></label>
      <label>Categoría<select id="nota-categoria">${opciones}</select></label>
      <label style="flex:1;min-width:200px">Título<input required maxlength="200" id="nota-titulo" placeholder="Ej.: Alta de empleado, acuerdo sindical, revisión de tarifas"></label></div>
      <label style="margin-top:10px">Observaciones<textarea required maxlength="20000" rows="5" id="nota-texto" placeholder="Escribí aquí los detalles..."></textarea></label>
      <label style="margin-top:10px">Imágenes o archivos adjuntos<input type="file" multiple id="nota-archivos"></label>
      <p class="muted">Hasta 5 archivos por anotación, de hasta 5 MB cada uno. Las imágenes JPG, PNG, GIF y WebP se muestran en la nota; los demás archivos se descargan.</p>
      <div id="nota-adjuntos-existentes"></div>
      <div class="row" style="margin-top:10px"><button id="nota-guardar" type="submit">Guardar anotación</button><button class="sec" id="nota-cancelar" type="button">Limpiar / Cancelar edición</button></div>
    </form>
    <div class="card"><div class="row"><label style="flex:1">Buscar<input type="search" id="nota-buscar" placeholder="Buscar en títulos y observaciones"></label><label>Categoría<select id="nota-filtro"><option value="">Todas</option>${opciones}</select></label></div><p class="muted" id="nota-cantidad"></p><div id="nota-lista"></div></div>`;
  let notas = [];
  const normalizar = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  function limpiar() {
    $('#nota-form').reset(); $('#nota-id').value = ''; $('#nota-fecha').value = CFG.hoy;
    $('#nota-encabezado').textContent = 'Nueva anotación'; $('#nota-guardar').textContent = 'Guardar anotación';
    $('#nota-adjuntos-existentes').innerHTML = '';
  }
  function mostrar() {
    const q = normalizar($('#nota-buscar').value.trim()), cat = $('#nota-filtro').value;
    const visibles = notas.filter((n) => (!cat || n.categoria === cat) && normalizar(n.titulo + ' ' + n.observaciones).includes(q));
    $('#nota-cantidad').textContent = `${visibles.length} anotación(es)`;
    $('#nota-lista').innerHTML = visibles.length ? visibles.map((n) => `<article style="border-top:1px solid #dde3ea;padding:12px 0">
      <div class="row" style="justify-content:space-between"><div><span class="muted">${fecha(n.fecha)} · ${categorias[n.categoria]}</span><h3 style="margin:4px 0">${esc(n.titulo)}</h3></div>
      <div><button type="button" class="sec chico" data-nota-editar="${n.id}">Editar</button> <button type="button" class="peligro chico" data-nota-eliminar="${n.id}">Eliminar</button></div></div>
      <div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px">${esc(n.observaciones)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px">${(n.adjuntos || []).map((a) => `<div style="max-width:100%;overflow-wrap:anywhere">
        ${a.tipo.startsWith('image/') ? `<a href="/api/anotaciones/adjuntos/${a.id}" target="_blank" rel="noopener"><img src="/api/anotaciones/adjuntos/${a.id}" alt="${esc(a.nombre)}" loading="lazy" style="display:block;max-width:100%;width:auto;max-height:220px;border:1px solid #dde3ea;border-radius:5px;margin-bottom:4px"></a>` : ''}
        <a href="/api/anotaciones/adjuntos/${a.id}?descargar=1">Descargar ${esc(a.nombre)}</a> <span class="muted">(${Math.ceil(a.tamano / 1024)} KB)</span>
      </div>`).join('')}</div></article>`).join('') : '<p>No hay anotaciones para este filtro.</p>';
    $$('[data-nota-editar]').forEach((b) => { b.onclick = () => {
      const n = notas.find((x) => x.id === Number(b.dataset.notaEditar));
      for (const [campo, valor] of Object.entries({ id: n.id, fecha: n.fecha, categoria: n.categoria, titulo: n.titulo, texto: n.observaciones })) $('#nota-' + campo).value = valor;
      $('#nota-archivos').value = '';
      $('#nota-adjuntos-existentes').innerHTML = (n.adjuntos || []).map((a) => `<label style="flex-direction:row;align-items:center;margin-top:5px"><input type="checkbox" class="nota-quitar-adjunto" value="${a.id}"> Quitar ${esc(a.nombre)} al guardar</label>`).join('');
      $('#nota-encabezado').textContent = 'Editar anotación'; $('#nota-guardar').textContent = 'Guardar cambios';
      $('#nota-form').scrollIntoView({ behavior: 'smooth' }); $('#nota-titulo').focus();
    }; });
    $$('[data-nota-eliminar]').forEach((b) => { b.onclick = tryRun(async () => {
      const n = notas.find((x) => x.id === Number(b.dataset.notaEliminar));
      if (!window.confirm(`¿Eliminar la anotación "${n.titulo}"?`)) return;
      await api('/api/anotaciones/' + n.id, { method: 'DELETE' });
      if ($('#nota-id').value === String(n.id)) limpiar();
      await cargar(); toast('Anotación eliminada');
    }); });
  }
  async function cargar() { notas = await api('/api/anotaciones'); mostrar(); }
  $('#nota-form').onsubmit = tryRun(async (e) => {
    e.preventDefault(); const id = $('#nota-id').value, b = $('#nota-guardar'); b.disabled = true;
    try {
      const archivos = [...$('#nota-archivos').files];
      const eliminar_adjuntos = $$('.nota-quitar-adjunto').filter((c) => c.checked).map((c) => Number(c.value));
      if ($$('.nota-quitar-adjunto').length - eliminar_adjuntos.length + archivos.length > 5) throw new Error('Máximo 5 archivos por anotación');
      if (archivos.some((a) => !a.size || a.size > 5242880)) throw new Error('Cada archivo debe tener contenido y pesar hasta 5 MB');
      const adjuntos = await Promise.all(archivos.map((archivo) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ nombre: archivo.name, base64: String(reader.result).split(',')[1] });
        reader.onerror = () => reject(new Error('No se pudo leer ' + archivo.name));
        reader.readAsDataURL(archivo);
      })));
      await api('/api/anotaciones' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: { fecha: $('#nota-fecha').value, titulo: $('#nota-titulo').value, categoria: $('#nota-categoria').value, observaciones: $('#nota-texto').value, adjuntos, eliminar_adjuntos } });
      limpiar(); await cargar(); toast('Anotación guardada');
    } finally { b.disabled = false; }
  });
  $('#nota-cancelar').onclick = limpiar; $('#nota-buscar').oninput = mostrar; $('#nota-filtro').onchange = mostrar;
  await cargar();
}
