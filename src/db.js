const { Pool, types } = require('pg');

// Devolver DATE como 'YYYY-MM-DD' (sin conversiones de zona horaria)
types.setTypeParser(1082, (v) => v);
// NUMERIC como número JS (importes con 2 decimales, sin riesgo práctico de precisión)
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

const connectionString = process.env.DATABASE_URL || '';
if (!connectionString && require.main !== module) {
  console.warn('Atención: falta la variable DATABASE_URL');
}

const pool = new Pool({
  connectionString,
  ssl: /localhost|127\.0\.0\.1|\.railway\.internal/.test(connectionString) || process.env.PGSSL === 'off'
    ? false
    : { rejectUnauthorized: false },
});

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, tx };
