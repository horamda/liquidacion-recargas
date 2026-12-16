require('./env');
const { pool } = require('./db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sucursales (
  id INT PRIMARY KEY,
  nombre TEXT NOT NULL,
  emisor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS empleados (
  id SERIAL PRIMARY KEY,
  legajo INT UNIQUE,
  nombre TEXT NOT NULL,
  puesto TEXT NOT NULL CHECK (puesto IN ('CHOFER','AYUDANTE')),
  condicion TEXT CHECK (condicion IN ('FIJO','TEMPORARIO')),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  alias TEXT[] NOT NULL DEFAULT '{}',
  creado TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tarifas (
  id SERIAL PRIMARY KEY,
  anio INT NOT NULL CHECK (anio BETWEEN 2000 AND 2100),
  mes INT NOT NULL CHECK (mes BETWEEN 1 AND 12),
  rol TEXT NOT NULL CHECK (rol IN ('CHOFER','AYUDANTE')),
  condicion TEXT NOT NULL CHECK (condicion IN ('FIJO','TEMPORARIO')),
  importe NUMERIC(14,2) NOT NULL CHECK (importe >= 0),
  UNIQUE (anio, mes, rol, condicion)
);

CREATE TABLE IF NOT EXISTS recargas (
  id SERIAL PRIMARY KEY,
  clave TEXT NOT NULL UNIQUE,
  fila INT,
  fecha DATE NOT NULL,
  camion TEXT,
  n_camion TEXT,
  sucursal_id INT REFERENCES sucursales(id),
  estado_planilla TEXT,
  fecha_pago_planilla TEXT,
  observaciones TEXT,
  eliminada_en_planilla BOOLEAN NOT NULL DEFAULT FALSE,
  actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recargas_fecha_idx ON recargas(fecha);
ALTER TABLE recargas ADD COLUMN IF NOT EXISTS validas TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS liquidaciones (
  id SERIAL PRIMARY KEY,
  fecha_pago DATE NOT NULL,
  desde DATE NOT NULL,
  hasta DATE NOT NULL,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  anulada BOOLEAN NOT NULL DEFAULT FALSE,
  creada TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recibos (
  id SERIAL PRIMARY KEY,
  numero INT NOT NULL UNIQUE,
  fecha DATE NOT NULL,
  empleado_id INT NOT NULL REFERENCES empleados(id),
  sucursal_id INT NOT NULL REFERENCES sucursales(id),
  importe NUMERIC(14,2) NOT NULL CHECK (importe > 0),
  concepto TEXT NOT NULL,
  detalle TEXT,
  tipo TEXT NOT NULL CHECK (tipo IN ('RECARGAS','OTRO')),
  liquidacion_id INT REFERENCES liquidaciones(id),
  lote TEXT,
  anulado BOOLEAN NOT NULL DEFAULT FALSE,
  creado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recibos_fecha_idx ON recibos(fecha);

CREATE TABLE IF NOT EXISTS recarga_personas (
  id SERIAL PRIMARY KEY,
  recarga_id INT NOT NULL REFERENCES recargas(id) ON DELETE CASCADE,
  posicion SMALLINT NOT NULL,             -- 0 = chofer, 1 = ayudante 1, 2 = ayudante 2
  rol TEXT NOT NULL CHECK (rol IN ('CHOFER','AYUDANTE')),
  nombre_planilla TEXT NOT NULL,
  empleado_id INT REFERENCES empleados(id),
  pagado_externo BOOLEAN NOT NULL DEFAULT FALSE,  -- marcado "Pagado" en la planilla antes de liquidar acá
  liquidacion_id INT REFERENCES liquidaciones(id),
  recibo_id INT REFERENCES recibos(id),
  condicion TEXT,                          -- congelados al liquidar
  importe NUMERIC(14,2),
  UNIQUE (recarga_id, posicion)
);
CREATE INDEX IF NOT EXISTS rp_pendientes_idx ON recarga_personas(liquidacion_id) WHERE liquidacion_id IS NULL;
ALTER TABLE liquidaciones ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'RECARGAS';
CREATE TABLE IF NOT EXISTS otros_movimientos (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL,
  empleado_id INT NOT NULL REFERENCES empleados(id),
  sucursal_id INT NOT NULL REFERENCES sucursales(id),
  concepto TEXT NOT NULL,
  importe NUMERIC(14,2) NOT NULL CHECK (importe > 0),
  detalle TEXT NOT NULL DEFAULT '',
  liquidacion_id INT REFERENCES liquidaciones(id),
  recibo_id INT REFERENCES recibos(id),
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((liquidacion_id IS NULL) = (recibo_id IS NULL))
);
ALTER TABLE otros_movimientos ALTER COLUMN empleado_id DROP NOT NULL;
ALTER TABLE recibos ALTER COLUMN empleado_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS otros_pendientes_idx ON otros_movimientos(fecha) WHERE liquidacion_id IS NULL;
CREATE TABLE IF NOT EXISTS otros_conceptos (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL CHECK (length(trim(nombre)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS otros_conceptos_nombre_idx ON otros_conceptos(lower(nombre));
ALTER TABLE empleados DROP CONSTRAINT IF EXISTS empleados_puesto_check;
CREATE TABLE IF NOT EXISTS anotaciones (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL,
  titulo TEXT NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  categoria TEXT NOT NULL CHECK (categoria IN ('GENERAL','EMPLEADOS','SINDICATO','TARIFAS')),
  observaciones TEXT NOT NULL CHECK (length(trim(observaciones)) BETWEEN 1 AND 20000),
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS anotacion_adjuntos (
  id SERIAL PRIMARY KEY,
  anotacion_id INT NOT NULL REFERENCES anotaciones(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,
  contenido BYTEA NOT NULL CHECK (octet_length(contenido) BETWEEN 1 AND 5242880)
);
CREATE INDEX IF NOT EXISTS anotacion_adjuntos_nota_idx ON anotacion_adjuntos(anotacion_id);
WITH primera_vez AS (
  INSERT INTO config(clave, valor) VALUES ('catalogo_otros_inicializado', 'true')
  ON CONFLICT DO NOTHING RETURNING clave
)
INSERT INTO otros_conceptos(nombre)
SELECT DISTINCT trim(concepto) FROM otros_movimientos
WHERE EXISTS (SELECT 1 FROM primera_vez) AND length(trim(concepto)) BETWEEN 1 AND 200
ON CONFLICT DO NOTHING;
`;

const CONFIG_INICIAL = {
  fecha_inicio: '2026-12-01',
  proximo_recibo: '1126',
  respetar_pagado_planilla: 'true',
  nombres_ignorados: 'MANO A MANO',
  concepto_recargas: 'Trabajos Distribución',
  sucursal_por_defecto: '1',
};

const SUCURSALES = [
  [1, 'Casa Central', 'del Palacio S.A - Casa Central'],
  [2, 'Dolores', 'del Palacio S.A - Dolores'],
];

// legajo, nombre, puesto, condición, alias (nombres como figuran en la planilla de recargas)
const EMPLEADOS = [
  [168, 'ACOSTA, CARLOS MANUEL', 'CHOFER', 'FIJO', ['ACOSTA CARLOS']],
  [11, 'ANDREONE, ALBERTO EZEQUIEL', 'CHOFER', 'FIJO', ['ANDREONE EZEQUIEL']],
  [166, 'DIAZ ARIAS, FABIO IDELFONZO', 'CHOFER', 'FIJO', ['DIAZ ARIAS FABIO']],
  [165, 'GAGO NUÑEZ, JAVIER EMMANUEL', 'CHOFER', 'FIJO', ['GAGO NUÑEZ JAVIER']],
  [58, 'PEREYRA, ESTEBAN GABRIEL', 'CHOFER', 'FIJO', ['PEREYRA GABRIEL']],
  [160, 'MARTIN, OSCAR', 'CHOFER', 'TEMPORARIO', ['MARTIN OSCAR']],
  [196, 'MENDIBURU, DIEGO GABRIEL', 'CHOFER', 'TEMPORARIO', ['MENDIBURU DIEGO']],
  [204, 'QUIROGA CAIÑA, MATIAS EMANUEL', 'CHOFER', 'TEMPORARIO', ['QUIROGA MATIAS']],
  [14, 'HERRERA, ALCIDES NELSON', 'CHOFER', 'TEMPORARIO', ['HERRERA ALCIDES']],
  [137, 'BUTTS, MANUEL EZEQUIEL', 'CHOFER', 'TEMPORARIO', ['BUTTE MANUEL', 'BUTTE EMANUEL']],
  [null, 'FERNANDEZ, ROBERTO', 'CHOFER', 'TEMPORARIO', ['FERNANDEZ ROBERTO']],
  [115, 'DE LEON, CRISTIAN', 'CHOFER', 'TEMPORARIO', ['DE LEON CRISTIAN', 'DE LEON GARCIA CRISTIAN']],
  [208, 'SPANGARO, MAURICIO EDUARDO', 'CHOFER', null, ['ESPANGARO MAURICIO', 'SPANGARO MAURICIO']],
  [802, 'CORDOBA, CARLOS GUSTAVO', 'CHOFER', null, ['CORDOBA GUSTAVO']],
  [805, 'BAIGORRIA, SERGIO DAVID', 'CHOFER', null, ['BAIGORRIA SERGIO']],
  [807, 'GONZALEZ, GUSTAVO ARIEL', 'CHOFER', null, ['GONZALEZ GUSTAVO']],
  [5, 'DIUBERTTI, JORGE RAFAEL', 'AYUDANTE', 'FIJO', ['DIUBERTTI JORGE']],
  [195, 'MARMORATO, LEONARDO PABLO', 'AYUDANTE', 'FIJO', ['MARMORATO LEONARDO']],
  [114, 'QUIROGA, DIEGO', 'AYUDANTE', 'FIJO', ['QUIROGA DIEGO']],
  [126, 'ROMERO, HECTOR', 'AYUDANTE', 'FIJO', ['ROMERO HECTOR']],
  [157, 'AMARILLA CASTILLO, GILBERTO', 'AYUDANTE', 'TEMPORARIO', ['AMARILLA GILBERTO', 'AMARILLA RAMON']],
  [94, 'HERRERA, SEBASTIAN ANDRES', 'AYUDANTE', 'TEMPORARIO', ['HERRERA SEBASTIAN']],
  [8, 'GOMEZ GALEANO, MIGUEL A.', 'AYUDANTE', 'TEMPORARIO', ['GOMEZ GALEANO MIGUEL']],
  [133, 'GUEDILLA, VICTOR ESTEBAN', 'AYUDANTE', 'TEMPORARIO', ['GUEDILLA VICTOR']],
  [91, 'ASTUDILLO, CARLOS NICANDRO', 'AYUDANTE', 'TEMPORARIO', ['ASTUDILLO NICANDRO']],
  [187, 'ESTANGA, FACUNDO IVAN', 'AYUDANTE', 'TEMPORARIO', ['ESTANGA FACUNDO']],
  [117, 'LOPEZ, JORGE NORBERTO', 'AYUDANTE', 'TEMPORARIO', ['LOPEZ JORGE']],
  [197, 'CARRIZO, FACUNDO NICOLAS', 'AYUDANTE', 'TEMPORARIO', ['CARRIZO FACUNDO']],
  [112, 'PORTILLO VAZQUEZ, HUGO', 'AYUDANTE', 'TEMPORARIO', ['PORTILLO HUGO']],
  [113, 'VERA ARTEAGA, ALEJANDRO CESAR', 'AYUDANTE', 'TEMPORARIO', ['VERA ARTEAGA', 'VERA ARTEAGA ALEJANDRO']],
  [null, 'JIMENEZ, FACUNDO', 'AYUDANTE', 'TEMPORARIO', ['JIMENEZ FACUNDO']],
  [188, 'GALLO, CRISTIAN JESUS', 'AYUDANTE', 'TEMPORARIO', ['GALLO CRISTIAN']],
  [206, 'VELIZ, MARIO GUILLERMO', 'AYUDANTE', 'TEMPORARIO', ['VELIZ MARIO']],
];

const TARIFAS_DIC_2026 = [
  ['CHOFER', 'FIJO', 110000],
  ['CHOFER', 'TEMPORARIO', 70000],
  ['AYUDANTE', 'FIJO', 80000],
  ['AYUDANTE', 'TEMPORARIO', 65000],
];

async function migrate() {
  await pool.query(SCHEMA);
  await pool.query(require('./horas-extras').SCHEMA);

  for (const [k, v] of Object.entries(CONFIG_INICIAL)) {
    await pool.query('INSERT INTO config(clave, valor) VALUES ($1,$2) ON CONFLICT DO NOTHING', [k, v]);
  }
  for (const [id, nombre, emisor] of SUCURSALES) {
    await pool.query('INSERT INTO sucursales(id, nombre, emisor) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, nombre, emisor]);
  }

  const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM empleados');
  if (n === 0) {
    for (const [legajo, nombre, puesto, condicion, alias] of EMPLEADOS) {
      await pool.query(
        'INSERT INTO empleados(legajo, nombre, puesto, condicion, alias) VALUES ($1,$2,$3,$4,$5)',
        [legajo, nombre, puesto, condicion, alias],
      );
    }
  }

  const { rows: [{ t }] } = await pool.query('SELECT count(*)::int AS t FROM tarifas');
  if (t === 0) {
    for (const [rol, condicion, importe] of TARIFAS_DIC_2026) {
      await pool.query(
        'INSERT INTO tarifas(anio, mes, rol, condicion, importe) VALUES (2026, 12, $1, $2, $3)',
        [rol, condicion, importe],
      );
    }
  }
}

module.exports = { migrate };

if (require.main === module) {
  migrate()
    .then(() => { console.log('Migración OK'); return pool.end(); })
    .catch((e) => { console.error(e); process.exit(1); });
}
