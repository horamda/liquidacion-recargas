const { parse } = require('csv-parse/sync');
const { pool, tx } = require('./db');
const INICIO = '2026-12-01';
function fechaInicio(valor, permitirVacio = true) {
  const texto=String(valor ?? '').trim();
  if(!texto && permitirVacio) return null;
  const partes=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  const fecha=partes?`${partes[3]}-${partes[2]}-${partes[1]}`:texto;
  const d=new Date(fecha+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==fecha || fecha<INICIO || fecha>'2100-12-31') throw new Error('Fecha de inicio inválida: usá una fecha desde el 01/12/2026');
  return fecha;
}
const legajoClave=(s)=>String(s??'').trim().toUpperCase().replace(/^0+(?=\d+$)/,'');
function catalogo(datos) {
  return [...new Map(datos.resumen.map((r)=>[String(r.empleado_id),{empleado_id:r.empleado_id,legajo:r.legajo,empleado:r.empleado}])).values()];
}
function prepararImportacion(csv, empleados) {
  if(typeof csv!=='string' || Buffer.byteLength(csv)>512000) throw new Error('El archivo CSV supera el tamaño permitido');
  let filas;
  try { filas=parse(csv,{bom:true,columns:(h)=>h.map((s)=>s.trim().toLowerCase()),delimiter:csv.split(/\r?\n/)[0].includes(';')?';':',',skip_empty_lines:true,trim:true}); }
  catch { throw new Error('CSV inválido: revisá las columnas legajo y fecha_inicio'); }
  if(!filas.length || filas.length>2000) throw new Error('El CSV debe contener entre 1 y 2000 filas');
  const vistos=new Set();
  return filas.map((r,i)=>{
    const coincidencias=empleados.filter((e)=>legajoClave(e.legajo) && legajoClave(e.legajo)===legajoClave(r.legajo));
    if(coincidencias.length!==1) throw new Error(`Fila ${i+2}: legajo ${String(r.legajo??'')} inexistente o ambiguo en Fichaya para el mes consultado`);
    const e=coincidencias[0];
    if(vistos.has(e.empleado_id)) throw new Error(`Fila ${i+2}: empleado repetido`);
    vistos.add(e.empleado_id);
    return {...e,fecha_inicio:fechaInicio(r.fecha_inicio,false)};
  });
}
async function leerAltas(empresa, client=pool) {
  const {rows}=await client.query('SELECT valor FROM config WHERE clave LIKE $1',[`fichaya-alta-${empresa}-%`]);
  return rows.map((r)=>JSON.parse(r.valor));
}
async function guardarAltas(empresa, items, empleados) {
  if(!Array.isArray(items) || !items.length || items.length>2000) throw new Error('No hay fechas para guardar');
  const vistos=new Set();
  const cambios=items.map((i)=>{
    const e=empleados.find((e)=>e.empleado_id===i.empleado_id);
    if(!e || vistos.has(i.empleado_id)) throw new Error('Empleado desconocido o repetido');
    vistos.add(i.empleado_id);
    return {...e,fecha_inicio:fechaInicio(i.fecha_inicio)};
  });
  await tx(async(c)=>{
    for(const r of cambios) {
      const clave=`fichaya-alta-${empresa}-${r.empleado_id}`;
      if(r.fecha_inicio===null) await c.query('DELETE FROM config WHERE clave=$1',[clave]);
      else await c.query('INSERT INTO config(clave,valor) VALUES ($1,$2) ON CONFLICT(clave) DO UPDATE SET valor=EXCLUDED.valor',[clave,JSON.stringify(r)]);
    }
  });
  return {actualizados:cambios.length};
}
function aplicarAltas(datos, altas) {
  const fechas=new Map(altas.map((a)=>[String(a.empleado_id),a.fecha_inicio]));
  return {...datos,dias:datos.dias.map((d)=>{
    const inicio=fechas.get(String(d.empleado_id)) || INICIO;
    return {...d,fecha_inicio:inicio,fuera_periodo:d.fecha<inicio};
  })};
}
module.exports={INICIO,fechaInicio,catalogo,prepararImportacion,leerAltas,guardarAltas,aplicarAltas};
