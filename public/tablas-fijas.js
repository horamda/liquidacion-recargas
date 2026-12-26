// Medir las columnas evita superponer celdas con nombres o controles de distinto ancho.
(() => {
 const main = document.querySelector('main');
 if (!main) return;
 const tablas = new Set();
 let pendiente = false;
 const programar = () => {
   if (pendiente) return;
   pendiente = true;
   requestAnimationFrame(actualizar);
 };
 const resize = new ResizeObserver(programar);
 function actualizar() {
   pendiente = false;
   for (const tabla of tablas) if (!main.contains(tabla)) {
     resize.unobserve(tabla); tablas.delete(tabla);
   }
   for (const tabla of main.querySelectorAll('table')) {
     if (!tablas.has(tabla)) {
       if (!tabla.parentElement.matches('.scroll, .historial-scroll, .tabla-scroll')) {
         const contenedor = document.createElement('div');
         contenedor.className = 'scroll tabla-scroll';
         tabla.before(contenedor); contenedor.append(tabla);
       }
       tabla.parentElement.classList.add('tabla-scroll');
       tabla.parentElement.tabIndex = 0;
       tabla.classList.add('tabla-fija');
       tablas.add(tabla); resize.observe(tabla);
     }
     if (!tabla.getBoundingClientRect().width) continue;
     const filas = [...tabla.rows];
     const referencia = filas.find(f => [...f.cells].every(c => c.colSpan === 1));
     if (!referencia) continue;
     const cantidadFijas = tabla.classList.contains('matriz-horas') ? 1 : 3;
     const anchos = [...referencia.cells].slice(0,cantidadFijas).map(c => c.getBoundingClientRect().width);
     for (const fila of filas) {
       let columna = 0, izquierda = 0;
       for (const celda of fila.cells) {
         const fija = columna < cantidadFijas && columna + celda.colSpan <= cantidadFijas;
         celda.classList.toggle('columna-fija', fija);
         if (fija) celda.style.setProperty('--columna-izquierda', izquierda + 'px');
         else celda.style.removeProperty('--columna-izquierda');
         for (let i = 0; i < celda.colSpan; i++) izquierda += anchos[columna++] || 0;
       }
     }
   }
 }
 new MutationObserver(programar).observe(main, {childList:true, subtree:true, characterData:true});
 main.addEventListener('toggle', programar, true);
 window.addEventListener('resize', programar);
 document.fonts?.ready.then(programar);
 programar();
})();
