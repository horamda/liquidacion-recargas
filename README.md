# Liquidación de recargas

App web para liquidar todas las semanas las recargas de reparto, emitir los recibos y sacar el informe mensual.

- **Recargas:** se leen de la planilla de Google *Equipos de reparto (histórico) → RECARGAS MDA*. La planilla tiene que seguir publicada en la web.
- **Datos guardados:** los liquidados, los recibos, las tarifas y los empleados se guardan en **Postgres (Railway)**.

## Qué hace

| Pantalla | Para qué sirve |
|---|---|
| **Liquidación semanal** | Se elige el viernes de pago y el período es del sábado anterior a ese viernes. También entran las recargas pendientes de semanas anteriores, desde la fecha de inicio (1/12/2026). Por cada persona se ve la cantidad como chofer y como ayudante, el importe y el detalle. Se puede destildar a alguien. Al **confirmar**, se numeran los recibos y las recargas quedan pagadas, así no se pagan dos veces. Una liquidación se puede **anular**: sus recibos quedan anulados y las recargas vuelven a quedar pendientes. |
| **Recargas** | Muestra lo importado de la planilla con el estado de cada persona: pendiente, recibo Nº, pagado en planilla, sin vincular o sin condición. |
| **Recibos** | Búsqueda, reimpresión (individual o en lote, con duplicado opcional) y anulación de los recibos por otros conceptos. |
| **Otros conceptos** | Recibos individuales o masivos (adelantos, viáticos, premios, etc.). Se puede poner un importe para todos o uno distinto por persona, y un detalle particular. |
| **Informe mensual** | El mismo formato que el informe de febrero: legajo, categoría, recargas como chofer y como ayudante, total por persona, totales y tabla de tarifas. Se imprime o se guarda como PDF. |
| **Empleados** | Altas, bajas y modificaciones: legajo, nombre, puesto, condición Fijo/Temporario y **nombres en planilla**. Esos nombres se usan para vincular lo que se escribe en la planilla ("ACOSTA CARLOS") con el empleado ("ACOSTA, CARLOS MANUEL", legajo 168). Arriba aparecen los nombres de la planilla que todavía no están vinculados, para asignarlos con un clic. |
| **Tarifas** | Altas, bajas y modificaciones por **mes/año + tipo (Chofer/Ayudante) + estado (Fijo/Temporario)**. Cada recarga se paga con la tarifa del mes en que se hizo. Si un mes no tiene tarifas, se usa la última anterior y se avisa. Hay un botón para copiar las tarifas de un mes a otro. |
| **Configuración** | Fecha de inicio, próximo número de recibo, concepto, textos a ignorar y emisor del recibo por sucursal (1 = Casa Central, 2 = Dolores). |

### Reglas de cálculo
- Cada fila de la planilla es **una recarga** por persona. El chofer (columna *Chofer / Responsable billetera*) cobra la tarifa de chofer. Cada ayudante (*Ayudante1*, *Ayudante2*) cobra la tarifa de ayudante.
- El importe depende del **rol en esa salida** y de la **condición del empleado** (Fijo o Temporario).
- Si la planilla dice **"Pagado"** en una fila, esa recarga no se vuelve a liquidar. Esto se puede desactivar en Configuración.
- Una recarga ya liquidada **no se modifica** aunque después cambie la planilla. La app avisa del conflicto.
- Si una persona tiene recargas en dos sucursales en la misma semana, sale un recibo por sucursal, cada uno con su emisor.
- Los recibos impresos van 2 por hoja A4, con el monto en letras generado automáticamente.

## Instalarla en Railway

1. Subí esta carpeta a un repositorio de GitHub (privado).
2. En Railway: **New Project → Deploy from GitHub repo** y elegí el repositorio.
3. En el mismo proyecto: **+ New → Database → PostgreSQL**.
4. En el servicio de la app, en **Variables**, agregá:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (es una referencia a la base: Railway la completa sola)
   - `APP_USER` y `APP_PASSWORD`: el usuario y la contraseña para entrar
5. En **Settings → Networking → Generate Domain** se crea la dirección pública.

Al arrancar, la app crea las tablas y carga los datos iniciales:
- los empleados, con legajo y condición
- las tarifas de diciembre 2026
- el próximo recibo, el Nº 1126

Sin GitHub, también se puede subir desde la carpeta con la CLI de Railway (`railway up`).

## Desarrollo local

```bash
npm install
DATABASE_URL=postgresql://postgres@localhost:5432/recargas npm start
npm test
```

Para probar sin conexión a internet se puede usar una copia local de la planilla: `SHEET_CSV_FILE=test/fixtures/planilla.csv`.

# Horas extras de logística

## Consulta online de Fichaya

En «Recargas por año» se puede comparar desde enero de 2025: dos años, totales por el mismo mes, diferencias y variaciones porcentuales, y detalle por empleado para un mes o el año completo. La sincronización importa el historial disponible desde el 01/01/2025 (o desde la fecha configurada si es anterior), mientras la liquidación sigue usando `fecha_inicio` como límite para pagos. El botón «Actualizar historial desde planilla» carga los registros históricos; no reconstruye datos ausentes en la fuente. Los ceros son ausencia de registros cargados, no una garantía de cobertura completa del período.

La solapa «Tarifas» reúne las secciones «Recargas» y «Horas extras por puesto». Esta última permite crear, consultar, editar y eliminar el importe final por hora extra, por puesto y mes. Comparte las tarifas con la carga manual y las asignaciones al personal de Fichaya. Los meses cerrados no admiten modificaciones y las tarifas en uso por jornadas o personas no pueden eliminarse. Se permiten puestos libres (Chofer, Ayudante, Supervisor, etc.) y se conserva una tarifa por puesto y mes.

En «Fechas de inicio por empleado» se pueden editar fechas manualmente o importar un CSV UTF-8 con columnas `legajo` y `fecha_inicio`, separado por coma o punto y coma. Acepta fechas `dd/mm/aaaa` o `aaaa-mm-dd`, desde el 01/12/2026. La importación muestra vista previa y rechaza legajos desconocidos, ambiguos o repetidos; solo actualiza las personas incluidas. Se vincula con los IDs de Fichaya del mes consultado, no con los IDs de empleados de recargas. Las fechas se guardan por empresa y empleado en `config` y rigen en todos los meses; borrar una fecha manual restablece el 01/12/2026. Los días anteriores aparecen fuera de período y no suman horas, extras ni importes estimados. No modifica la fecha de ingreso original de Fichaya.

El calendario mensual permite seleccionar días no laborables, jornadas especiales con límite horario y jornadas habituales, con un motivo opcional. Se guarda junto con las reglas por empresa y mes. Los domingos siempre son no laborables. Las fechas 07/12, 25/12 y 31/12 de 2026 se incorporan como valores iniciales si no existe una lista guardada; los límites semanales ya configurados se conservan.

«Traer calendario de Fichaya» consulta el endpoint de solo lectura `/api/v1/external/dias-no-laborables` de la API 1.6.0, recorre sus páginas y conserva los ámbitos de empresa, sucursal y sector. Guarda una copia mensual al pulsar «Guardar reglas y recalcular»; no se actualiza sola ni escribe en Fichaya. Una excepción local prevalece sobre la copia importada. Las reglas de sucursal o sector se aplican a las jornadas correspondientes, no a todo el personal. Ante errores de importación se conserva la copia anterior.

La solapa Horas extras abre la consulta online por mes, empleado y sede. Usa `GET /api/v1/external/horas-extras` desde el servidor y muestra todos los empleados devueltos por ese endpoint (sectores Operaciones, Almacén y Logística de Casa Central y Dolores), también cuando no tienen extras. Incluye detalle diario, horas normales, trabajadas, excedente y aprobadas, y alertas de revisión. La carga manual y sus liquidaciones siguen disponibles mediante el enlace de la vista online.

Configurar en el servicio de esta aplicación: `FICHAYA_BASE_URL` (por defecto `https://control-asistencia.up.railway.app`), `FICHAYA_USERNAME`, `FICHAYA_PASSWORD` y `FICHAYA_EMPRESA_ID` con el ID real. Usar el usuario técnico y su contraseña original; no el hash ni credenciales del panel. Las credenciales y el token permanecen en el servidor. Reiniciar el servicio después de configurarlas.

En local, copiar `.env.example` a `.env` y completarlo: el servidor lo carga al arrancar (`src/env.js`). Las variables ya definidas en el entorno tienen prioridad.

El cliente inicia sesión con token temporal, lo renueva al vencer o ante un 401 y reutiliza consultas durante 60 segundos. La página consulta cada minuto mientras esté visible y activa. No es una conexión push ni una sincronización permanente en segundo plano. Ante errores conserva los últimos resultados visibles con un aviso de desactualización.

El resumen por fichadas utiliza los tramos de la API 1.5.0: suma los intervalos completos sin sumar pausas entre tramos. Calcula las extras por día como el excedente del límite y luego suma el mes, sin compensar jornadas cortas. Los límites iniciales son 8 horas de lunes a viernes, 4 los sábados y 0 los domingos (todo extra); se editan y guardan por empresa y mes mediante `/api/fichaya/reglas`, en la tabla `config`. Los turnos nocturnos se asignan al día de ingreso. Los días con tramos faltantes, incompletos, superpuestos, salidas automáticas o estado revisar quedan pendientes y no suman extras. Se requieren tramos para calcular: no se sustituye su ausencia por los minutos del horario programado.

Los estados de aprobación y los importes estimados sobre extras aprobadas en Fichaya se muestran aparte y conservan su criterio. El cálculo por fichadas no registra pagos ni modifica jornadas manuales o cierres.

Verificación: `node --test test/fichaya.test.js` prueba autenticación, renovación, caché, alcance y sumas con respuestas simuladas. La verificación real requiere las credenciales y la empresa configuradas.

## Carga manual y liquidación

La solapa **Horas extras** registra jornadas de Casa Central y Dolores con el personal del catálogo de Empleados. Primero seleccioná el mes y cargá los importes finales por hora extra para cada tipo de puesto (por ejemplo Supervisor, Gerente u Operario interno).

Cada jornada admite hasta ocho tramos: se suma el tiempo trabajado sin incluir los cortes. De lunes a viernes las primeras ocho horas son normales; los sábados, las primeras cuatro. Los minutos excedentes se pagan proporcionalmente al importe por hora, redondeando cada jornada a centavos. No se aplican multiplicadores ni reglas especiales de feriados. Los domingos se rechazan hasta definir su regla. Para turnos nocturnos se marca salida al día siguiente; se usa la fecha de ingreso para determinar la regla y el mes.

El resumen mensual agrupa por empleado y sede. Confirmar guarda una copia de los cálculos de ambas sedes y bloquea las jornadas y tarifas de ese mes. Reabrir permite corregirlas y volver a confirmar. Este cierre no emite recibos ni acredita pagos. El detalle se puede descargar como CSV.

Las tablas se crean automáticamente al iniciar la aplicación mediante la migración habitual. Las pruebas de cálculo se ejecutan con `node --test test/horas-extras.test.js`; las pruebas de API requieren `TEST_DATABASE_URL` apuntando exclusivamente a una base de prueba cuyo nombre contenga `test`.

## Filtro VALIDAS del informe mensual

El informe y su impresi?n/PDF permiten elegir R (Real), S (Simulado) o AMBOS. AMBOS es la opci?n inicial e incluye tambi?n filas sin clasificaci?n. La sincronizaci?n importa la columna VALIDAS y actualiza su valor en recargas existentes. Tras desplegar, sincronizar la planilla para completar los valores hist?ricos; el filtro afecta ?nicamente al informe mensual.

### Elegibilidad para pago de horas extras

Cobran por puesto OPERARIO DE ALMACEN, ANALISTA DE LOGISTICA, SUPERVISOR DE ALMACEN, JEFE DE ALMACEN y GERENTE (incluye GERENTE OPERACIONES y GERENTE DE OPERACIONES). Los puestos genéricos OPERARIO INTERNO (PICKEROS), OPERARIO INTERNO, OPERARIO y SUPERVISOR/A o SUPERVISOR requieren sector ALMACEN. No se incluyen automáticamente otros jefes, choferes, ayudantes ni otros puestos.

Fichaya aporta el sector y se vincula el puesto del padrón local por legajo único (no por nombre ni ID). Legajos ausentes o ambiguos quedan sin habilitar. Para carga manual, completar el nuevo campo Sector en Empleados; los registros anteriores quedan sin sector hasta su revisión. Las nuevas importaciones conservan el sector del archivo.

Las tarifas deben corresponder a la categoría del empleado. Las asignaciones antiguas no eluden esta regla. Se conservan las horas para consulta de todos los puestos; los importes abiertos se recalculan con elegibilidad y los cierres históricos conservan su snapshot. Los importes Fichaya siguen siendo estimaciones de extras aprobadas, sin registrar pagos.

En Empleados se puede marcar **Autorizar horas extras por excepción** para una persona de cualquier otro puesto. La autorización se guarda por empleado y se aplica a los meses abiertos, tanto en Fichaya como en carga manual. Requiere tarifa mensual del mismo puesto; no permite usar una tarifa ajena. Desmarcarla revoca la excepción y vuelve a la regla por puesto. Los cierres existentes no se modifican.

### Liquidación local y Excel de revisión

La consulta de Horas extras y la descarga Excel incluyen solo personal habilitado por puesto o excepción individual. El importe usa los minutos extra calculados localmente con las reglas, calendario y altas guardados; no requiere aprobación en Fichaya. Las jornadas cortas no descuentan y las ausencias confirmadas se marcan sin débito. Los tramos completos con salida automática o marca revisar se calculan y conservan su advertencia; los incompletos se omiten. Sin tramos suficientes, fechas inválidas o superposiciones, queda pendiente.

Descargar Excel exporta un .xlsx con Resumen, Detalle diario, Tramos y Criterios, usando mes, sede y búsqueda seleccionados y una consulta actualizada al servidor. Se indican valores sin tarifa, advertencias y ausencias, con tiempos numéricos y filtros. Es una liquidación calculada para revisar: no registra un pago ni cierre.
