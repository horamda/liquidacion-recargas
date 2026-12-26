const fs = require('fs');
const { parse } = require('csv-parse/sync');
const { pool, tx } = require('./db');
const { parseFechaPlanilla, normalizarNombre } = require('./util');
const { getConfig } = require('./config');

const URL_POR_DEFECTO = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTRrt57z-QDSRmDblvUV6AHs_Q1og0qgW0Ec-fp1L0QjLr8R_346nhHEkKsndqka-wQUdKSc2-3PizX/pub?gid=1883083406&single=true&output=csv';

async function leerCSV() {
  if (process.env.SHEET_CSV_FILE) return fs.readFileSync(process.env.SHEET_CSV_FILE, 'utf8');
  const url = process.env.SHEET_CSV_URL || URL_POR_DEFECTO;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`No se pudo leer la planilla (HTTP ${res.status})`);
  const txt = await res.text();
  if (/^\s*<!DOCTYPE html|<html/i.test(txt)) throw new Error('La planilla no devolvió CSV: revisá que siga publicada en la web como CSV');
  return txt;
}

// Ubica columnas por nombre de encabezado (toma la primera si hay repetidas, p.ej. "N° Camion")
function mapearColumnas(header) {
  const norm = header.map((h) => normalizarNombre(h));
  const buscar = (...pruebas) => {
    for (const p of pruebas) {
      const i = norm.findIndex((h) => p instanceof RegExp ? p.test(h) : h === p);
      if (i >= 0) return i;
    }
    return -1;
  };
  const cols = {
    fecha: buscar('FECHA'),
    camion: buscar('CAMION'),
    chofer: buscar(/^CHOFER/),
    ay1: buscar('AYUDANTE1', 'AYUDANTE 1'),
    ay2: buscar('AYUDANTE2', 'AYUDANTE 2'),
    estado: buscar('ESTADO'),
    validas: buscar('VALIDAS', 'VALIDAR'),
    nCamion: buscar(/^N.? ?CAMION$/, /^N CAMION$/, /^NO CAMION$/),
    fechaPago: buscar('FECHA DE PAGO'),
    obs: buscar('OBSERVACIONES'),
    sucursal: buscar('SUCURSAL ID', 'SUCURSAL'),
  };
  for (const k of ['fecha', 'chofer', 'ay1', 'ay2']) {
    if (cols[k] < 0) throw new Error(`No encuentro la columna "${k}" en la planilla. Encabezados: ${header.join(' | ')}`);
  }
  return cols;
}

function parsearFilas(csvTexto) {
  const filas = parse(csvTexto, { relax_column_count: true, skip_empty_lines: false });
  if (!filas.length) return [];
  const cols = mapearColumnas(filas[0]);
  const celda = (f, i) => (i >= 0 && f[i] != null ? String(f[i]).trim() : '');
  const out = [];
  filas.slice(1).forEach((f, idx) => {
    const fecha = parseFechaPlanilla(celda(f, cols.fecha));
    if (!fecha) return;
    out.push({
      fila: idx + 2, // número de fila en la hoja (1 = encabezado)
      fecha,
      camion: celda(f, cols.camion),
      nCamion: celda(f, cols.nCamion),
      chofer: celda(f, cols.chofer),
      ay1: celda(f, cols.ay1),
      ay2: celda(f, cols.ay2),
      estado: celda(f, cols.estado),
      validas: celda(f, cols.validas).toUpperCase(),
      fechaPago: celda(f, cols.fechaPago),
      obs: celda(f, cols.obs),
      sucursal: Number(celda(f, cols.sucursal)) || null,
    });
  });
  return out;
}

// Índice alias -> empleado_id (si un alias apunta a 2 empleados, queda ambiguo = null)
async function indiceEmpleados(client) {
  const { rows } = await client.query('SELECT id, nombre, alias FROM empleados');
  const idx = new Map();
  const poner = (k, id) => {
    if (!k) return;
    if (idx.has(k) && idx.get(k) !== id) idx.set(k, null);
    else idx.set(k, id);
  };
  for (const e of rows) {
    poner(normalizarNombre(e.nombre), e.id);
    for (const a of e.alias || []) poner(normalizarNombre(a), e.id);
  }
  return idx;
}

async function sincronizar() {
  const csv = await leerCSV();
  const filas = parsearFilas(csv);
  return tx(async (client) => {
    const cfg = await getConfig(client);
    // Importar historial para informes sin ampliar el período habilitado para pagos.
    const inicio = cfg.fecha_inicio < '2025-01-01' ? cfg.fecha_inicio : '2025-01-01';
    const respetarPagado = cfg.respetar_pagado_planilla === 'true';
    const ignorados = new Set(String(cfg.nombres_ignorados || '').split(/[,;\n]/).map(normalizarNombre).filter(Boolean));
    const sucDef = Number(cfg.sucursal_por_defecto) || 1;
    const { rows: sucs } = await client.query('SELECT id FROM sucursales');
    const sucValidas = new Set(sucs.map((s) => s.id));
    const emp = await indiceEmpleados(client);

    const resumen = { leidas: filas.length, consideradas: 0, nuevas: 0, actualizadas: 0, eliminadas: 0, conflictos: [] };
    const ordinal = new Map();
    const vistas = new Set();

    for (const f of filas) {
      if (f.fecha < inicio) continue;
      resumen.consideradas++;
      const base = `${f.fecha}|${normalizarNombre(f.nCamion || f.camion)}`;
      const n = (ordinal.get(base) || 0) + 1;
      ordinal.set(base, n);
      const clave = `${base}|${n}`;
      vistas.add(clave);
      const sucursal = sucValidas.has(f.sucursal) ? f.sucursal : sucDef;
      const pagadoExterno = respetarPagado && normalizarNombre(f.estado) === 'PAGADO';

      const { rows: [r] } = await client.query(
        `INSERT INTO recargas(clave, fila, fecha, camion, n_camion, sucursal_id, estado_planilla, fecha_pago_planilla, observaciones, validas, eliminada_en_planilla, actualizado)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,now())
         ON CONFLICT (clave) DO UPDATE SET fila=EXCLUDED.fila, camion=EXCLUDED.camion, n_camion=EXCLUDED.n_camion,
           sucursal_id=EXCLUDED.sucursal_id, estado_planilla=EXCLUDED.estado_planilla,
           fecha_pago_planilla=EXCLUDED.fecha_pago_planilla, observaciones=EXCLUDED.observaciones,
           validas=EXCLUDED.validas, eliminada_en_planilla=FALSE, actualizado=now()
         RETURNING id, (xmax = 0) AS nueva`,
        [clave, f.fila, f.fecha, f.camion, f.nCamion, sucursal, f.estado, f.fechaPago, f.obs, f.validas],
      );
      if (r.nueva) resumen.nuevas++; else resumen.actualizadas++;

      const { rows: existentes } = await client.query('SELECT * FROM recarga_personas WHERE recarga_id=$1', [r.id]);
      const porPos = new Map(existentes.map((p) => [p.posicion, p]));
      const nombres = [f.chofer, f.ay1, f.ay2];
      for (let pos = 0; pos < 3; pos++) {
        const nombre = nombres[pos];
        const nn = normalizarNombre(nombre);
        const vacio = !nn || ignorados.has(nn);
        const ex = porPos.get(pos);
        if (ex && ex.liquidacion_id) {
          if (vacio || normalizarNombre(ex.nombre_planilla) !== nn) {
            resumen.conflictos.push(`Fila ${f.fila} (${f.fecha}): "${ex.nombre_planilla}" ya fue liquidado y en la planilla ahora dice "${nombre || '(vacío)'}". No se modificó.`);
          }
          continue;
        }
        if (vacio) {
          if (ex) await client.query('DELETE FROM recarga_personas WHERE id=$1', [ex.id]);
          continue;
        }
        const empleadoId = emp.get(nn) ?? null;
        const rol = pos === 0 ? 'CHOFER' : 'AYUDANTE';
        if (ex) {
          await client.query(
            'UPDATE recarga_personas SET rol=$2, nombre_planilla=$3, empleado_id=$4, pagado_externo=$5 WHERE id=$1',
            [ex.id, rol, nombre, empleadoId, pagadoExterno],
          );
        } else {
          await client.query(
            'INSERT INTO recarga_personas(recarga_id, posicion, rol, nombre_planilla, empleado_id, pagado_externo) VALUES ($1,$2,$3,$4,$5,$6)',
            [r.id, pos, rol, nombre, empleadoId, pagadoExterno],
          );
        }
      }
    }

    // Recargas que ya no están en la planilla
    const { rows: enDb } = await client.query(
      `SELECT r.id, r.clave, r.fecha, r.fila,
              EXISTS (SELECT 1 FROM recarga_personas p WHERE p.recarga_id=r.id AND p.liquidacion_id IS NOT NULL) AS liquidada
       FROM recargas r WHERE r.fecha >= $1 AND NOT r.eliminada_en_planilla`, [inicio],
    );
    for (const r of enDb) {
      if (vistas.has(r.clave)) continue;
      if (r.liquidada) {
        await client.query('UPDATE recargas SET eliminada_en_planilla=TRUE WHERE id=$1', [r.id]);
        resumen.conflictos.push(`La recarga del ${r.fecha} (fila ${r.fila}) ya estaba liquidada y desapareció de la planilla. Quedó marcada como "eliminada en planilla".`);
      } else {
        await client.query('DELETE FROM recargas WHERE id=$1', [r.id]);
        resumen.eliminadas++;
      }
    }
    await client.query(`INSERT INTO config(clave, valor) VALUES ('ultima_sincronizacion', $1)
                        ON CONFLICT (clave) DO UPDATE SET valor=EXCLUDED.valor`, [new Date().toISOString()]);
    return resumen;
  });
}

// Vuelve a vincular nombres de planilla con empleados (después de editar alias)
async function revincular() {
  return tx(async (client) => {
    const emp = await indiceEmpleados(client);
    const { rows } = await client.query('SELECT id, nombre_planilla, empleado_id FROM recarga_personas WHERE liquidacion_id IS NULL');
    let cambios = 0;
    for (const p of rows) {
      const id = emp.get(normalizarNombre(p.nombre_planilla)) ?? null;
      if (id !== p.empleado_id) {
        await client.query('UPDATE recarga_personas SET empleado_id=$2 WHERE id=$1', [p.id, id]);
        cambios++;
      }
    }
    return cambios;
  });
}

module.exports = { sincronizar, revincular, parsearFilas, URL_POR_DEFECTO };

// Uso: node src/planilla.js  -> sincroniza una vez
if (require.main === module) {
  sincronizar().then((r) => { console.log(r); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
