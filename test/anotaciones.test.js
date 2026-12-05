const test = require('node:test');
const assert = require('node:assert/strict');

test('anotaciones: crear, consultar, editar y eliminar mediante API', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.match(url.pathname, /test/);
  process.env.DATABASE_URL = url.toString();
  const { pool } = require('../src/db');
  const { migrate } = require('../src/migrate');
  let server;
  try {
    await migrate();
    const { app } = require('../src/server');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const root = `http://127.0.0.1:${server.address().port}`;
    const request = (path, method = 'GET', body) => fetch(root + '/api/anotaciones' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const original = { fecha: '2026-12-05', titulo: 'Acuerdo sindicato', categoria: 'SINDICATO', observaciones: 'Primera línea\nSegunda línea <texto literal>' };
    for (const cambios of [{ fecha: '2026-02-30' }, { titulo: ' ' }, { categoria: 'INVALIDA' }, { observaciones: '' }]) {
      assert.equal((await request('', 'POST', { ...original, ...cambios })).status, 400);
    }
    const creada = await request('', 'POST', original);
    assert.equal(creada.status, 200);
    const nota = await creada.json();
    assert.equal(nota.observaciones, original.observaciones);
    const editar = await request('/' + nota.id, 'PUT', { ...original, titulo: 'Tarifas acordadas', categoria: 'TARIFAS' });
    assert.equal(editar.status, 200);
    await migrate(); // Las notas persisten tras ejecutar nuevamente la migración.
    const lista = await (await request('')).json();
    assert.equal(lista.find((n) => n.id === nota.id).titulo, 'Tarifas acordadas');
    assert.equal(lista.find((n) => n.id === nota.id).categoria, 'TARIFAS');
    assert.equal((await request('/' + nota.id, 'DELETE')).status, 200);
    assert.equal((await (await request('')).json()).some((n) => n.id === nota.id), false);
    assert.equal((await request('/' + nota.id, 'PUT', original)).status, 404);
    assert.equal((await request('/' + nota.id, 'DELETE')).status, 404);
    const html = await (await fetch(root)).text();
    assert.match(html, /href="#anotaciones"/);
    assert.equal((await fetch(root + '/anotaciones.js')).status, 200);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});
