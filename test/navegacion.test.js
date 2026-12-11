const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function entorno() {
  let responder;
  const avisos = [];
  const contexto = vm.createContext({
    document: {
      querySelector: () => ({appendChild: (d) => avisos.push(d.textContent)}),
      createElement: () => ({remove() {}}),
    },
    location: {hash:'#recargas'}, window: {}, console: {error() {}},
    setTimeout: () => {},
    fetch: () => new Promise((resolve) => { responder=resolve; }),
  });
  const codigo=fs.readFileSync(require.resolve('../public/app.js'),'utf8').split('// ================= Router =================')[0];
  vm.runInContext(codigo,contexto);
  return {contexto,avisos,responder: (data) => responder({ok:true,json:async()=>data})};
}

test('la respuesta de otra solapa no toca el DOM ni genera un aviso',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("tryRun(async()=>{await api('/api/recargas'); throw Error('No debe continuar');})()",e.contexto);
  e.contexto.location.hash='#liquidacion';
  e.responder([]);
  await tarea;
  assert.deepEqual(e.avisos,[]);
});

test('descarta respuestas incluso si se sale y se vuelve a la misma solapa',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("api('/api/recargas')",e.contexto);
  vm.runInContext('vistaActual += 2',e.contexto);
  e.responder([]);
  await assert.rejects(tarea,(error)=>error.vistaDescartada===true);
});

test('la consulta de la pantalla vigente sigue devolviendo sus datos',async()=>{
  const e=entorno();
  const tarea=vm.runInContext("api('/api/recargas')",e.contexto);
  e.responder({total:123});
  assert.equal((await tarea).total,123);
});
