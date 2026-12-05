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
    const png = { nombre: 'imagen.png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=' };
    const documento = { nombre: 'acuerdo.html', tipo: 'image/png', base64: Buffer.from('<script>alert(1)</script>').toString('base64') };
    for (const cambios of [{ fecha: '2026-02-30' }, { titulo: ' ' }, { categoria: 'INVALIDA' }, { observaciones: '' }]) {
      assert.equal((await request('', 'POST', { ...original, ...cambios })).status, 400);
    }
    assert.equal((await request('', 'POST', { ...original, adjuntos: Array(6).fill(png) })).status, 400);
    assert.equal((await request('', 'POST', { ...original, adjuntos: [{ nombre: 'vacio', base64: '' }] })).status, 400);
    assert.equal((await request('', 'POST', { ...original, adjuntos: [{ nombre: 'grande', base64: Buffer.alloc(5242881).toString('base64') }] })).status, 400);
    const creada = await request('', 'POST', { ...original, adjuntos: [png, documento] });
    assert.equal(creada.status, 200);
    const nota = await creada.json();
    assert.equal(nota.observaciones, original.observaciones);
    const editar = await request('/' + nota.id, 'PUT', { ...original, titulo: 'Tarifas acordadas', categoria: 'TARIFAS' });
    assert.equal(editar.status, 200);
    await migrate(); // Las notas persisten tras ejecutar nuevamente la migración.
    const lista = await (await request('')).json();
    assert.equal(lista.find((n) => n.id === nota.id).titulo, 'Tarifas acordadas');
    assert.equal(lista.find((n) => n.id === nota.id).categoria, 'TARIFAS');
    const adjuntos = lista.find((n) => n.id === nota.id).adjuntos;
    assert.equal(adjuntos.length, 2, 'Editar el texto conserva los archivos');
    assert.equal(adjuntos[0].tipo, 'image/png');
    assert.equal(adjuntos[1].tipo, 'application/octet-stream', 'No confiar en el tipo indicado por el cliente');
    assert.ok(adjuntos.every((a) => a.contenido === undefined));
    const imagen = await fetch(root + '/api/anotaciones/adjuntos/' + adjuntos[0].id);
    assert.equal(imagen.headers.get('content-type'), 'image/png');
    assert.match(imagen.headers.get('content-disposition'), /^inline/);
    assert.equal(Buffer.from(await imagen.arrayBuffer()).toString('base64'), png.base64);
    const doc = await fetch(root + '/api/anotaciones/adjuntos/' + adjuntos[1].id);
    assert.match(doc.headers.get('content-disposition'), /^attachment/);
    assert.equal(doc.headers.get('x-content-type-options'), 'nosniff');
    const descarga = await fetch(root + '/api/anotaciones/adjuntos/' + adjuntos[0].id + '?descargar=1');
    assert.match(descarga.headers.get('content-disposition'), /^attachment/);
    assert.equal((await request('/' + nota.id, 'PUT', { ...original, titulo: 'No guardar', eliminar_adjuntos: [999999] })).status, 400);
    assert.equal((await (await request('')).json()).find((n) => n.id === nota.id).titulo, 'Tarifas acordadas', 'Error revierte toda la edición');
    assert.equal((await request('/' + nota.id, 'PUT', { ...original, eliminar_adjuntos: [adjuntos[1].id] })).status, 200);
    assert.equal((await fetch(root + '/api/anotaciones/adjuntos/' + adjuntos[1].id)).status, 404);
    assert.equal((await request('/' + nota.id, 'DELETE')).status, 200);
    assert.equal((await fetch(root + '/api/anotaciones/adjuntos/' + adjuntos[0].id)).status, 404, 'Borrar nota elimina sus adjuntos');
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
