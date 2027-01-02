const { pool, tx } = require('./db');
const { getConfig, reservarNumeros } = require('./config');
const { periodoSemana, fechaCorta, fechaLarga } = require('./util');

// ---------- Tarifas ----------
// Busca la tarifa del mes de la recarga; si ese mes no tiene, usa la última vigente anterior.
function crearBuscadorTarifas(tarifas) {
  const ordenadas = [...tarifas].sort((a, b) => (b.anio * 12 + b.mes) - (a.anio * 12 + a.mes));
  return (fechaISO, rol, condicion) => {
    const periodo = Number(fechaISO.slice(0, 4)) * 12 + Number(fechaISO.slice(5, 7));
    const t = ordenadas.find((x) => x.rol === rol && x.condicion === condicion && (x.anio * 12 + x.mes) <= periodo);
    return t ? { importe: Number(t.importe), anio: t.anio, mes: t.mes, exacta: (t.anio * 12 + t.mes) === periodo } : null;
  };
}

async function cargarTarifas(client = pool) {
  const { rows } = await client.query('SELECT * FROM tarifas');
  return crearBuscadorTarifas(rows);
}

// ---------- Vista previa de liquidación ----------
// Toma todo lo pendiente desde fecha_inicio hasta el viernes de pago
// (la semana sábado→viernes + lo atrasado de semanas anteriores).
async function calcular(viernes, client = pool) {
  const { desde, hasta } = periodoSemana(viernes, true);
  const cfg = await getConfig(client);
  const tarifa = await cargarTarifas(client);

  const { rows } = await client.query(
    `SELECT p.id, p.rol, p.nombre_planilla, p.empleado_id, r.fecha, r.camion, r.n_camion, r.fila,
            r.sucursal_id, r.observaciones,
            e.legajo, e.nombre AS empleado, e.condicion, e.puesto, e.activo
     FROM recarga_personas p
     JOIN recargas r ON r.id = p.recarga_id
     LEFT JOIN empleados e ON e.id = p.empleado_id
     WHERE p.liquidacion_id IS NULL AND NOT p.pagado_externo AND NOT r.eliminada_en_planilla
       AND r.fecha >= $1 AND r.fecha <= $2
     ORDER BY r.fecha, r.fila, p.posicion`,
    [cfg.fecha_inicio, hasta],
  );

  const avisos = [];
  const grupos = new Map(); // empleado_id|sucursal -> item
  for (const p of rows) {
    const ref = `${fechaLarga(p.fecha)} fila ${p.fila} (${p.camion || p.n_camion || 's/camión'})`;
    if (!p.empleado_id) {
      avisos.push({ tipo: 'sin_empleado', nombre: p.nombre_planilla, texto: `"${p.nombre_planilla}" no está vinculado a ningún empleado — ${ref}` });
      continue;
    }
    if (!p.condicion) {
      avisos.push({ tipo: 'sin_condicion', nombre: p.empleado, texto: `${p.empleado} no tiene condición (Permanente/Temporario) cargada — ${ref}` });
      continue;
    }
    const t = tarifa(p.fecha, p.rol, p.condicion);
    if (!t) {
      avisos.push({ tipo: 'sin_tarifa', texto: `No hay tarifa ${p.rol} ${p.condicion} para ${p.fecha.slice(5, 7)}/${p.fecha.slice(0, 4)} — ${ref}` });
      continue;
    }
    const clave = `${p.empleado_id}|${p.sucursal_id}`;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        empleado_id: p.empleado_id, legajo: p.legajo, empleado: p.empleado, condicion: p.condicion,
        sucursal_id: p.sucursal_id, cant_chofer: 0, cant_ayudante: 0, importe: 0, atrasadas: 0, lineas: [],
      });
    }
    const g = grupos.get(clave);
    if (p.rol === 'CHOFER') g.cant_chofer++; else g.cant_ayudante++;
    if (p.fecha < desde) g.atrasadas++;
    g.importe = Math.round((g.importe + t.importe) * 100) / 100;
    g.lineas.push({ rp_id: p.id, fecha: p.fecha, rol: p.rol, importe: t.importe, camion: p.camion, fila: p.fila, tarifa_heredada: !t.exacta });
  }

  const items = [...grupos.values()].sort((a, b) => a.empleado.localeCompare(b.empleado));
  for (const it of items) it.detalle = detalleRecibo(it.lineas);
  const sinTarifaExacta = new Set();
  for (const it of items) for (const l of it.lineas) if (l.tarifa_heredada) sinTarifaExacta.add(l.fecha.slice(0, 7));
  for (const m of sinTarifaExacta) {
    avisos.push({ tipo: 'tarifa_heredada', texto: `No hay tarifas cargadas para ${m.slice(5)}/${m.slice(0, 4)}: se usó la última vigente anterior.` });
  }

  const total = Math.round(items.reduce((s, i) => s + i.importe, 0) * 100) / 100;
  return { viernes, desde, hasta, items, avisos, total, concepto: conceptoRecibo(cfg, desde, hasta) };
}

function conceptoRecibo(cfg, desde, hasta) {
  return `${cfg.concepto_recargas || 'Trabajos Distribución'} - Recargas del ${fechaCorta(desde)} al ${fechaLarga(hasta)}`;
}

// "corresponde a: 28/11 (chofer), 02/12 x2 (ayudante) — 1 chofer, 2 ayudante"
function detalleRecibo(lineas) {
  const porDia = new Map();
  for (const l of lineas) {
    const k = `${l.fecha}|${l.rol}`;
    porDia.set(k, (porDia.get(k) || 0) + 1);
  }
  const partes = [...porDia.entries()].sort().map(([k, n]) => {
    const [fecha, rol] = k.split('|');
    return `${fechaCorta(fecha)}${n > 1 ? ' x' + n : ''} ${rol === 'CHOFER' ? 'chof.' : 'ayud.'}`;
  });
  const ch = lineas.filter((l) => l.rol === 'CHOFER').length;
  const ay = lineas.length - ch;
  const resumen = [ch ? `${ch} chofer` : '', ay ? `${ay} ayudante` : ''].filter(Boolean).join(' + ');
  return `corresponde a: ${partes.join(', ')} (${resumen})`;
}

// ---------- Confirmar: crea liquidación + recibos y marca las recargas ----------
async function confirmar(viernes, { excluir = [] } = {}) {
  return tx(async (client) => {
    // Bloqueo para que no se confirmen dos liquidaciones en paralelo
    await client.query('LOCK TABLE liquidaciones IN EXCLUSIVE MODE');
    const prev = await calcular(viernes, client);
    const excluidos = new Set(excluir.map(String));
    const items = prev.items.filter((i) => !excluidos.has(`${i.empleado_id}|${i.sucursal_id}`) && i.importe > 0);
    if (!items.length) throw new Error('No hay nada para liquidar');
    const total = Math.round(items.reduce((s, i) => s + i.importe, 0) * 100) / 100;

    const { rows: [liq] } = await client.query(
      'INSERT INTO liquidaciones(fecha_pago, desde, hasta, total) VALUES ($1,$2,$3,$4) RETURNING *',
      [prev.viernes, prev.desde, prev.hasta, total],
    );
    const numeros = await reservarNumeros(client, items.length);
    const recibos = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const { rows: [rec] } = await client.query(
        `INSERT INTO recibos(numero, fecha, empleado_id, sucursal_id, importe, concepto, detalle, tipo, liquidacion_id, lote)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'RECARGAS',$8,$9) RETURNING *`,
        [numeros[i], prev.viernes, it.empleado_id, it.sucursal_id, it.importe, prev.concepto, it.detalle, liq.id, `LIQ-${liq.id}`],
      );
      recibos.push(rec);
      for (const l of it.lineas) {
        const { rowCount } = await client.query(
          `UPDATE recarga_personas SET liquidacion_id=$2, recibo_id=$3, condicion=$4, importe=$5
           WHERE id=$1 AND liquidacion_id IS NULL`,
          [l.rp_id, liq.id, rec.id, it.condicion, l.importe],
        );
        if (rowCount !== 1) throw new Error('Otra persona liquidó estas recargas al mismo tiempo. Volvé a calcular.');
      }
    }
    return { liquidacion: liq, recibos };
  });
}

// Anula una liquidación: anula sus recibos y deja las recargas pendientes de nuevo
async function anular(liquidacionId) {
  return tx(async (client) => {
    await client.query('LOCK TABLE liquidaciones IN EXCLUSIVE MODE');
    const { rows: [liq] } = await client.query('SELECT * FROM liquidaciones WHERE id=$1 FOR UPDATE', [liquidacionId]);
    if (!liq) throw new Error('Liquidación inexistente');
    if (liq.anulada) throw new Error('La liquidación ya estaba anulada');
    await client.query('UPDATE liquidaciones SET anulada=TRUE WHERE id=$1', [liquidacionId]);
    await client.query('UPDATE recibos SET anulado=TRUE WHERE liquidacion_id=$1', [liquidacionId]);
    await client.query('UPDATE otros_movimientos SET liquidacion_id=NULL, recibo_id=NULL WHERE liquidacion_id=$1', [liquidacionId]);
    await client.query(
      'UPDATE recarga_personas SET liquidacion_id=NULL, recibo_id=NULL, condicion=NULL, importe=NULL WHERE liquidacion_id=$1',
      [liquidacionId],
    );
    return { ok: true };
  });
}

// ---------- Informe mensual (formato planilla de febrero) ----------
// Cuenta todas las recargas del mes por fecha de la recarga. Las ya liquidadas usan el importe
// congelado al liquidar; las pendientes se valorizan con la tarifa vigente.
async function informeMensual(anio, mes, validas = 'AMBOS') {
  validas = String(validas).trim().toUpperCase();
  if (!['R', 'S', 'AMBOS'].includes(validas)) throw new Error('Filtro VALIDAS inválido: elegí R, S o AMBOS');
  const desde = `${anio}-${String(mes).padStart(2, '0')}-01`;
  const hastaExcl = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
  // Cada registro de recargas representa una salida, independientemente de su tripulación.
  const { rows: [salidas] } = await pool.query(
    `SELECT COUNT(*)::int AS salidas_camiones FROM recargas r
     WHERE r.fecha >= $1 AND r.fecha < $2 AND NOT r.eliminada_en_planilla
       AND ($3 = 'AMBOS' OR r.validas = $3)`,
    [desde, hastaExcl, validas],
  );
  const tarifa = await cargarTarifas();
  const { rows } = await pool.query(
    `SELECT p.rol, p.importe AS importe_liq, p.condicion AS condicion_liq, p.liquidacion_id, p.pagado_externo,
            p.nombre_planilla, r.fecha, r.sucursal_id,
            e.id AS empleado_id, e.legajo, e.nombre, e.puesto, e.condicion
     FROM recarga_personas p
     JOIN recargas r ON r.id = p.recarga_id
     LEFT JOIN empleados e ON e.id = p.empleado_id
     WHERE r.fecha >= $1 AND r.fecha < $2 AND NOT r.eliminada_en_planilla
       AND ($3 = 'AMBOS' OR r.validas = $3)`,
    [desde, hastaExcl, validas],
  );
  const filas = new Map();
  const sinVincular = new Map();
  for (const p of rows) {
    if (!p.empleado_id) { sinVincular.set(p.nombre_planilla, (sinVincular.get(p.nombre_planilla) || 0) + 1); continue; }
    if (!filas.has(p.empleado_id)) {
      filas.set(p.empleado_id, {
        legajo: p.legajo, nombre: p.nombre, puesto: p.puesto, condicion: p.condicion,
        cant_chofer: 0, cant_ayudante: 0, total_chofer: 0, total_ayudante: 0, total: 0,
        liquidado: 0, pendiente: 0, pagado_planilla: 0, sin_valorizar: 0,
      });
    }
    const f = filas.get(p.empleado_id);
    let importe = null;
    if (p.liquidacion_id) importe = Number(p.importe_liq);
    else if (p.condicion) { const t = tarifa(p.fecha, p.rol, p.condicion); importe = t ? t.importe : null; }
    if (p.rol === 'CHOFER') f.cant_chofer++; else f.cant_ayudante++;
    if (importe === null) { f.sin_valorizar++; continue; }
    if (p.rol === 'CHOFER') f.total_chofer += importe; else f.total_ayudante += importe;
    f.total += importe;
    if (p.liquidacion_id) f.liquidado += importe;
    else if (p.pagado_externo) f.pagado_planilla += importe;
    else f.pendiente += importe;
  }
  const lista = [...filas.values()].sort((a, b) => (a.legajo ?? 99999) - (b.legajo ?? 99999) || a.nombre.localeCompare(b.nombre));
  const sum = (k) => Math.round(lista.reduce((s, f) => s + f[k], 0) * 100) / 100;
  const { rows: tarifasMes } = await pool.query(
    'SELECT rol, condicion, importe FROM tarifas WHERE anio=$1 AND mes=$2 ORDER BY rol, condicion', [anio, mes],
  );
  return {
    anio, mes, validas, filas: lista,
    tarifas: tarifasMes,
    totales: {
      salidas_camiones: salidas.salidas_camiones,
      cant_chofer: sum('cant_chofer'), cant_ayudante: sum('cant_ayudante'),
      total_chofer: sum('total_chofer'), total_ayudante: sum('total_ayudante'), total: sum('total'),
      liquidado: sum('liquidado'), pendiente: sum('pendiente'), pagado_planilla: sum('pagado_planilla'),
    },
    sin_vincular: [...sinVincular.entries()].map(([nombre, cant]) => ({ nombre, cant })),
  };
}

module.exports = { calcular, confirmar, anular, informeMensual, crearBuscadorTarifas, detalleRecibo };
