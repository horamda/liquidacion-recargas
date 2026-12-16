// Carga .env en desarrollo local. En Railway no existe el archivo y se usan las variables del servicio.
// Las variables ya definidas en el entorno tienen prioridad sobre el archivo.
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); }
catch (err) { if (err.code !== 'ENOENT') throw err; }
