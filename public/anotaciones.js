/* global api, main, CFG, $, $$, esc, fecha, toast, tryRun */
async function vAnotaciones() {
  const categorias = { GENERAL: 'General', EMPLEADOS: 'Empleados', SINDICATO: 'Sindicato', TARIFAS: 'Tarifas' };
  const opciones = Object.entries(categorias).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  main.innerHTML = `<div class="notas-cabecera"><div><h2>Anotaciones y observaciones</h2><p>Empleados, acuerdos y tarifas: toda la información en un solo lugar.</p></div><a class="notas-ir-form" href="#nota-form" id="nota-nueva">+ Nueva anotación</a></div>
    <form class="card nota-editor" id="nota-form"><h3 id="nota-encabezado" style="margin-top:0">Nueva anotación</h3><input type="hidden" id="nota-id">
      <div class="row"><label>Fecha<input required type="date" id="nota-fecha" value="${CFG.hoy}"></label>
      <label>Categoría<select id="nota-categoria">${opciones}</select></label>
      <label style="flex:1;min-width:200px">Título<input required maxlength="200" id="nota-titulo" placeholder="Ej.: Alta de empleado, acuerdo sindical, revisión de tarifas"></label></div>
      <label style="margin-top:10px">Observaciones<textarea required maxlength="20000" rows="5" id="nota-texto" placeholder="Escribí aquí los detalles..."></textarea></label>
      <div class="nota-zona-archivos"><label>Imágenes o archivos adjuntos<input type="file" multiple id="nota-archivos"></label>
      <p class="muted">Hasta 5 archivos de 5 MB cada uno. Las imágenes se muestran en la nota.</p></div>
      <div id="nota-adjuntos-existentes"></div>
      <div class="row" style="margin-top:10px"><button id="nota-guardar" type="submit">Guardar anotación</button><button class="sec" id="nota-cancelar" type="button">Limpiar / Cancelar edición</button></div>
    </form>
    <section class="notas-archivo"><div class="notas-filtros"><label>Buscar anotaciones<input type="search" id="nota-buscar" placeholder="Título, empleado, acuerdo…"></label><label>Categoría<select id="nota-filtro"><option value="">Todas</option>${opciones}</select></label><span id="nota-cantidad" role="status"></span></div><div class="notas-grid" id="nota-lista"></div></section>`;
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
    $('#nota-lista').innerHTML = visibles.length ? visibles.map((n) => `<article class="nota-tarjeta" data-categoria="${esc(n.categoria)}">
      <div class="nota-meta"><span class="nota-categoria">${categorias[n.categoria]}</span><time datetime="${esc(n.fecha)}">${fecha(n.fecha)}</time></div>
      <h3 class="nota-titulo">${esc(n.titulo)}</h3>
      <div class="nota-contenido">${esc(n.observaciones)}</div>
      ${(n.adjuntos || []).length ? `<div class="nota-adjuntos"><p class="nota-adjuntos-titulo">Adjuntos · ${n.adjuntos.length}</p><div class="nota-adjuntos-grid">${n.adjuntos.map((a) => `<div class="nota-adjunto">
        ${a.tipo.startsWith('image/') ? `<a class="nota-imagen" href="/api/anotaciones/adjuntos/${a.id}" target="_blank" rel="noopener" title="Abrir imagen completa"><img src="/api/anotaciones/adjuntos/${a.id}" alt="${esc(a.nombre)}" loading="lazy"></a>` : '<span class="nota-archivo-icono" aria-hidden="true">ARCHIVO</span>'}
        <a class="nota-descarga" href="/api/anotaciones/adjuntos/${a.id}?descargar=1" title="Descargar ${esc(a.nombre)}">${esc(a.nombre)}</a><span class="nota-tamano">${Math.ceil(a.tamano / 1024)} KB · Descargar</span>
      </div>`).join('')}</div></div>` : ''}
      <footer class="nota-acciones"><button type="button" class="sec chico" data-nota-editar="${n.id}">Editar anotación</button><button type="button" class="peligro chico" data-nota-eliminar="${n.id}">Eliminar</button></footer>
      </article>`).join('') : '<div class="notas-vacio"><h3>No hay anotaciones para mostrar</h3><p>Agregá una nota o probá con otra búsqueda.</p></div>';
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
  $('#nota-nueva').onclick = (e) => { e.preventDefault(); limpiar(); $('#nota-form').scrollIntoView({ behavior: 'smooth' }); $('#nota-titulo').focus(); };
  await cargar();
}
