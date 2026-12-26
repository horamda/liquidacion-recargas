const normalizar = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
const PUESTOS = ['OPERARIO DE ALMACEN','ANALISTA DE LOGISTICA','SUPERVISOR DE ALMACEN','GERENTE','JEFE DE ALMACEN'];
function categoria(puesto, sector = '') {
 const p = normalizar(puesto), almacen = normalizar(sector) === 'ALMACEN';
 if (['GERENTE','GERENTE OPERACIONES','GERENTE DE OPERACIONES'].includes(p)) return PUESTOS[3];
 if (p === 'JEFE DE ALMACEN') return PUESTOS[4];
 if (p === 'ANALISTA DE LOGISTICA') return PUESTOS[1];
 if (p === 'OPERARIO DE ALMACEN' || (almacen && ['OPERARIO','OPERARIO INTERNO','OPERARIO INTERNO (PICKEROS)'].includes(p))) return PUESTOS[0];
 if (p === 'SUPERVISOR DE ALMACEN' || (almacen && ['SUPERVISOR','SUPERVISOR/A'].includes(p))) return PUESTOS[2];
 return null;
}
function evaluar(empleado = {}, tarifa) {
 const categoria_pago = categoria(empleado.puesto, empleado.sector_nombre || empleado.sector) || (empleado.extras_autorizado === true ? normalizar(empleado.puesto) : null);
 const habilitado_pago = Boolean(categoria_pago);
 const tarifa_compatible = habilitado_pago && Boolean(tarifa) && (categoria(tarifa.tipo, 'ALMACEN') === categoria_pago || (empleado.extras_autorizado === true && normalizar(tarifa.tipo) === normalizar(empleado.puesto)));
 return {categoria_pago, habilitado_pago, tarifa_compatible,
   motivo_pago: !habilitado_pago ? 'Puesto o sector no habilitado para cobrar extras' : !tarifa_compatible ? 'Falta una tarifa del mes compatible con el puesto' : 'Habilitado'};
}
const legajo = (v) => normalizar(v).replace(/^0+(?=\d)/,'');
function vincular(datos, empleados) {
 const identidades = new Map();
 for (const r of datos.resumen) {
   const key = legajo(r.legajo);
   if (!identidades.has(key)) identidades.set(key, new Set());
   identidades.get(key).add(r.empleado_id);
 }
 return {...datos, resumen:datos.resumen.map(r => {
   const matches = empleados.filter(e => legajo(r.legajo) && legajo(e.legajo) === legajo(r.legajo));
   const empleado = matches.length === 1 && identidades.get(legajo(r.legajo)).size === 1 ? matches[0] : null;
   return {...r, puesto:empleado?.puesto || null, extras_autorizado:empleado?.extras_autorizado === true};
 })};
}
function filtrarHabilitados(datos) {
 const claves=new Set(datos.resumen.filter(r=>evaluar(r).habilitado_pago).map(r=>`${r.empleado_id}|${r.sucursal_id}`));
 const incluir=r=>claves.has(`${r.empleado_id}|${r.sucursal_id}`);
 return {...datos,resumen:datos.resumen.filter(incluir),dias:datos.dias.filter(incluir),
   ...(datos.calculo?{calculo:{...datos.calculo,dias:datos.calculo.dias.filter(incluir),resumen:datos.calculo.resumen.filter(incluir)}}:{})};
}
module.exports = {PUESTOS, categoria, evaluar, vincular, filtrarHabilitados};
