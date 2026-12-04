const { pool } = require('./db');

async function getConfig(client = pool) {
  const { rows } = await client.query('SELECT clave, valor FROM config');
  return Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
}

const EDITABLES = ['fecha_inicio', 'proximo_recibo', 'respetar_pagado_planilla', 'nombres_ignorados', 'concepto_recargas', 'sucursal_por_defecto'];

async function setConfig(valores, client = pool) {
  for (const [k, v] of Object.entries(valores)) {
    if (!EDITABLES.includes(k)) continue;
    await client.query(
      'INSERT INTO config(clave, valor) VALUES ($1,$2) ON CONFLICT (clave) DO UPDATE SET valor=EXCLUDED.valor',
      [k, String(v)],
    );
  }
}

// Reserva `cantidad` números de recibo consecutivos (dentro de una transacción)
async function reservarNumeros(client, cantidad) {
  const { rows: [r] } = await client.query("SELECT valor FROM config WHERE clave='proximo_recibo' FOR UPDATE");
  const { rows: [m] } = await client.query('SELECT COALESCE(MAX(numero),0) AS max FROM recibos');
  const desde = Math.max(Number(r.valor) || 1, Number(m.max) + 1);
  await client.query("UPDATE config SET valor=$1 WHERE clave='proximo_recibo'", [String(desde + cantidad)]);
  return Array.from({ length: cantidad }, (_, i) => desde + i);
}

module.exports = { getConfig, setConfig, reservarNumeros };
