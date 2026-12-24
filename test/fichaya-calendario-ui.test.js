const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('calendario carga excepciones anteriores, edita jornada especial e importa ámbitos sin perder lo local',async()=>{
 const elementos=new Map();
 const $=(id)=>{
   if(!elementos.has(id)) elementos.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,isConnected:true,addEventListener(){}});
   return elementos.get(id);
 };
 $('#fmes').value='2026-12';
 const registros=[{id:1,fecha:'2026-12-24',motivo:'Cierre',empresa_id:1,sucursal_id:2,sector_id:3}];
 let guardado;
 const contexto=vm.createContext({$,CFG:{hoy:'2026-12-24'},main:{innerHTML:''},
   esc:(s)=>String(s??''),fecha:(s)=>s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4),money:String,
   window:{addEventListener(){},removeEventListener(){}},setInterval:()=>1,clearInterval(){},
   api:async(url,opts)=>{
     if(url.startsWith('/api/fichaya/reglas') && !opts) return {semana:480,sabado:360,domingo:0,no_laborables:['2026-12-07','2026-12-25','2026-12-31']};
     if(url==='/api/fichaya/estado') return {configurado:false,faltantes:['FICHAYA_PASSWORD']};
     if(url.startsWith('/api/fichaya/calendario')) return {registros};
     if(url==='/api/fichaya/reglas' && opts) {guardado=JSON.parse(JSON.stringify(opts.body));return opts.body.reglas;}
     throw Error('Consulta de horas pendiente de autenticación');
   },
 });
 vm.runInContext(fs.readFileSync(require.resolve('../public/fichaya.js'),'utf8'),contexto);
 await contexto.vFichaya();
 assert.match($('#fcal-dias').innerHTML,/2026-12-31/);
 assert.equal($('#freg-guardar').disabled,false);
 $('#fcal-dias').onclick({target:{closest:()=>({dataset:{calDia:'2026-12-24'}})}});
 $('#fcal-tipo').value='especial'; $('#fcal-limite').value='4'; $('#fcal-motivo').value='Jornada reducida';
 $('#fcal-aplicar').onclick();
 await $('#fcal-importar').onclick();
 assert.match($('#fcal-origen').textContent,/Sucursal 2/);
 await $('#freg-guardar').onclick();
 assert.equal(guardado.mes,'2026-12');
 assert.equal(guardado.reglas.sabado,360);
 assert.deepEqual(guardado.reglas.no_laborables,[]);
 assert.equal(guardado.reglas.excepciones.length,4);
 assert.equal(guardado.reglas.excepciones.find((e)=>e.fecha==='2026-12-24').limite,240);
 assert.deepEqual(guardado.reglas.calendario_fichaya,registros);
});
