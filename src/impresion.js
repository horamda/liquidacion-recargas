const { numeroALetras, fechaLarga, moneda, MESES } = require('./util');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BASE_CSS = `
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#111;background:#eee}
  .barra{position:sticky;top:0;background:#1f3b57;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;z-index:2}
  .barra button{font-size:15px;padding:6px 14px;cursor:pointer}
  @media print{.barra{display:none} body{background:#fff}}
  @page{size:A4;margin:10mm}
`;

function recibosHTML(recibos, { copias = 1 } = {}) {
  const bloques = [];
  for (const r of recibos) {
    for (let c = 0; c < copias; c++) {
      bloques.push(reciboHTML(r, copias > 1 ? (c === 0 ? 'ORIGINAL' : 'DUPLICADO') : ''));
    }
  }
  const total = recibos.filter((r) => !r.anulado).reduce((s, r) => s + Number(r.importe), 0);
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Recibos</title>
<style>${BASE_CSS}
  .hoja{width:190mm;margin:10px auto;background:#fff}
  .recibo{height:131mm;border:1.5px solid #333;padding:7mm 9mm;margin-bottom:6mm;position:relative;page-break-inside:avoid;background:#eef5ef;display:flex;flex-direction:column;justify-content:space-between}
  .recibo:nth-child(2n){page-break-after:always;break-after:page;margin-bottom:0}
  @media print{.hoja{margin:0}}
  .fila{display:flex;align-items:flex-end;gap:8px;margin:4px 0}
  .lbl{font-weight:bold;white-space:nowrap;font-size:15px}
  .linea{flex:1;border-bottom:1px solid #333;text-align:center;font-size:14px;padding:2px 4px;min-height:20px}
  .caja{border:1.5px solid #333;padding:3px 10px;font-weight:bold;font-size:15px;background:#fff}
  .top{display:flex;justify-content:space-between;align-items:center}
  .copia{position:absolute;top:2mm;left:50%;transform:translateX(-50%);font-size:10px;letter-spacing:2px;color:#555}
  .anulado{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:60px;color:rgba(200,0,0,.35);font-weight:bold;transform:rotate(-20deg);pointer-events:none}
  .pie{display:flex;justify-content:space-between;align-items:flex-end;margin-top:6px}
  .firma{width:55%}
  .leg{font-size:12px;color:#444}
</style></head><body>
<div class="barra"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
<span>${recibos.length} recibo(s) — Total ${esc(moneda(total))}</span></div>
<div class="hoja">${bloques.join('\n')}</div></body></html>`;
}

function reciboHTML(r, copia) {
  return `<div class="recibo">
  ${copia ? `<div class="copia">${copia}</div>` : ''}
  ${r.anulado ? '<div class="anulado">ANULADO</div>' : ''}
  <div class="top">
    <div class="fila"><span class="lbl">Fecha :</span><span class="caja">${esc(fechaLarga(r.fecha))}</span></div>
    <div class="fila"><span class="lbl">Recibo Nº</span><span class="caja">${esc(r.numero)}</span></div>
  </div>
  <div class="fila"><span class="lbl">Recibí de</span><span class="linea"><b>${esc(r.emisor)}</b></span></div>
  <div class="fila"><span class="lbl">La cantidad de $</span><span class="linea">${esc(numeroALetras(r.importe))}</span></div>
  <div class="fila"><span class="lbl">En concepto de :</span><span class="linea">${esc(r.concepto)}</span></div>
  <div class="fila"><span class="linea" style="font-size:13px">${esc(r.detalle || '')}</span></div>
  <div class="pie">
    <div class="fila"><span class="lbl">Son : $</span><span class="caja">${esc(moneda(r.importe))}</span></div>
    <div class="firma">
      <div class="fila"><span class="lbl">Firma :</span><span class="linea"></span></div>
      <div class="fila"><span class="lbl">Aclaración :</span><span class="linea" style="text-align:left"><b>${esc(r.empleado)}</b></span></div>
      <div class="leg">Legajo: ${esc(r.legajo ?? '—')} · ${esc(r.sucursal)}</div>
    </div>
  </div>
</div>`;
}

function informeHTML(inf) {
  const t = inf.totales;
  const tarifas = inf.tarifas.length
    ? inf.tarifas.map((x) => `<tr><td>${x.rol === 'CHOFER' ? 'Chofer' : 'Ayudante'}</td><td>${x.condicion === 'FIJO' ? 'Permanente' : 'Temporario'}</td><td class="n">${esc(moneda(x.importe))}</td></tr>`).join('')
    : '<tr><td colspan="3"><i>Sin tarifas cargadas para este mes</i></td></tr>';
  const filas = inf.filas.map((f) => `<tr>
    <td class="c">${esc(f.legajo ?? '')}</td>
    <td>${esc(({ CHOFER: 'Chofer', AYUDANTE: 'Ayud.' })[f.puesto] || f.puesto)}</td>
    <td>${esc(f.nombre)}</td>
    <td class="c">${f.condicion ? (f.condicion === 'FIJO' ? 'P' : 'T') : '?'}</td>
    <td class="c">${f.cant_chofer || ''}</td>
    <td class="c">${f.cant_ayudante || ''}</td>
    <td class="n">${esc(moneda(f.total))}</td>
    <td class="n">${f.pendiente ? esc(moneda(f.pendiente)) : ''}</td>
  </tr>`).join('');
  const titulo = `${MESES[inf.mes - 1]} ${inf.anio}`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Informe recargas ${esc(titulo)}</title>
<style>${BASE_CSS}
  .hoja{width:190mm;margin:10px auto;background:#fff;padding:6mm}
  table{border-collapse:collapse;width:100%;font-size:12px}
  th,td{border:1px solid #888;padding:3px 5px}
  th{background:#1f3b57;color:#fff}
  .cab td{background:#1f3b57;color:#fff;font-weight:bold}
  .n{text-align:right;white-space:nowrap}.c{text-align:center}
  tbody tr:nth-child(even){background:#e8f0f8}
  h1{font-size:18px;margin:0 0 8px;text-transform:capitalize}
  .tar{width:60%;margin-top:14px}
  .aviso{color:#a00;font-size:12px;margin-top:8px}
</style></head><body>
<div class="barra"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
<div class="hoja">
<h1>Recargas — ${esc(titulo)}</h1>
<table>
 <thead>
  <tr class="cab"><td colspan="4" class="c">${esc(titulo.toUpperCase())}</td><td class="c">${t.cant_chofer}</td><td class="c">${t.cant_ayudante}</td><td class="c">${t.cant_chofer + t.cant_ayudante}</td><td></td></tr>
  <tr><th>Legajo</th><th>Categ.</th><th>Apellido y nombre</th><th>P/T</th><th>Recargas chofer</th><th>Recargas ayudantes</th><th>Total</th><th>Pendiente</th></tr>
  <tr><td colspan="4" class="n"><b>TOTAL</b></td><td class="n">${esc(moneda(t.total_chofer))}</td><td class="n">${esc(moneda(t.total_ayudante))}</td><td class="n"><b>${esc(moneda(t.total))}</b></td><td class="n">${esc(moneda(t.pendiente))}</td></tr>
 </thead>
 <tbody>${filas || '<tr><td colspan="8" class="c"><i>Sin recargas en el mes</i></td></tr>'}</tbody>
</table>
<table class="tar"><thead><tr><th colspan="3">Tarifas de las recargas — ${esc(titulo)}</th></tr><tr><th>Tipo</th><th>Estado</th><th>Importe</th></tr></thead><tbody>${tarifas}</tbody></table>
<p style="font-size:12px">Liquidado: ${esc(moneda(t.liquidado))} · Pagado según planilla (antes del sistema): ${esc(moneda(t.pagado_planilla))} · Pendiente: ${esc(moneda(t.pendiente))}</p>
${inf.sin_vincular.length ? `<p class="aviso">Sin vincular a empleado (no suman): ${inf.sin_vincular.map((s) => `${esc(s.nombre)} (${s.cant})`).join(', ')}</p>` : ''}
${inf.filas.some((f) => f.sin_valorizar) ? '<p class="aviso">Hay recargas sin valorizar (falta condición o tarifa).</p>' : ''}
</div></body></html>`;
}

module.exports = { recibosHTML, informeHTML };
