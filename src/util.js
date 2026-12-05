// ---------- Número a letras (español rioplatense) ----------
const UNIDADES = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve',
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos',
  'setecientos', 'ochocientos', 'novecientos'];

// 0..999. apocope=true => "uno" pasa a "un" (antes de "mil"/"millones")
function tresCifras(n, apocope) {
  if (n === 0) return '';
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const r = n % 100;
  let s = CENTENAS[c];
  if (r > 0) {
    let t;
    if (r < 30) {
      t = UNIDADES[r];
    } else {
      const d = Math.floor(r / 10);
      const u = r % 10;
      t = DECENAS[d] + (u ? ' y ' + UNIDADES[u] : '');
    }
    if (apocope) {
      t = t.replace(/veintiuno$/, 'veintiún').replace(/(^|\s)uno$/, '$1un');
    }
    s = (s ? s + ' ' : '') + t;
  }
  return s;
}

function enteroALetras(n) {
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1e6);
  const miles = Math.floor((n % 1e6) / 1000);
  const resto = n % 1000;
  const partes = [];
  if (millones) {
    partes.push(millones === 1 ? 'un millón' : tresCifras(millones, true) + ' millones');
  }
  if (miles) {
    partes.push(miles === 1 ? 'mil' : tresCifras(miles, true) + ' mil');
  }
  if (resto) partes.push(tresCifras(resto, false));
  return partes.join(' ');
}

// 333960 -> "TRESCIENTOS TREINTA Y TRES MIL NOVECIENTOS SESENTA CON 00/100"
function numeroALetras(importe) {
  const centavosTotales = Math.round(Number(importe) * 100);
  if (!Number.isFinite(centavosTotales) || centavosTotales < 0) throw new Error('Importe inválido');
  const entero = Math.floor(centavosTotales / 100);
  if (entero >= 1e12) throw new Error('Importe demasiado grande');
  const cent = String(centavosTotales % 100).padStart(2, '0');
  return `${enteroALetras(entero)} con ${cent}/100`.toUpperCase();
}

// ---------- Fechas (siempre como 'YYYY-MM-DD', sin zona horaria) ----------
function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function toISO(dt) {
  return dt.toISOString().slice(0, 10);
}
function sumarDias(iso, dias) {
  const dt = parseISO(iso);
  dt.setUTCDate(dt.getUTCDate() + dias);
  return toISO(dt);
}
function diaSemana(iso) { // 0 = domingo ... 5 = viernes, 6 = sábado
  return parseISO(iso).getUTCDay();
}
// Período de liquidación: sábado anterior al viernes de pago, hasta ese viernes.
function periodoSemana(viernes, permitirOtraFecha = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(viernes || '')) throw new Error('Fecha inválida');
  if (!Number.isFinite(Date.parse(viernes)) || new Date(viernes).toISOString().slice(0, 10) !== viernes) throw new Error('Fecha inválida');
  if (!permitirOtraFecha && diaSemana(viernes) !== 5) throw new Error('La fecha de pago tiene que ser un viernes');
  return { desde: sumarDias(viernes, -6), hasta: viernes };
}
// Viernes de la semana en curso (o el próximo, si hoy es sábado)
function viernesActual(hoyISO) {
  const dow = diaSemana(hoyISO);
  const delta = (5 - dow + 7) % 7;
  return sumarDias(hoyISO, delta);
}
// '4/12/2026' -> '2026-12-04'
function parseFechaPlanilla(s) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(s || '');
  if (!m) return null;
  const d = Number(m[1]); const mo = Number(m[2]); const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (toISO(parseISO(iso)) !== iso) return null;
  return iso;
}
function fechaCorta(iso) { // '2026-12-04' -> '04/12'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}
function fechaLarga(iso) { // '2026-12-04' -> '04/12/2026'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}
function hoyAR() {
  // Fecha actual en Argentina (UTC-3, sin horario de verano)
  return toISO(new Date(Date.now() - 3 * 3600 * 1000));
}

// ---------- Nombres ----------
function normalizarNombre(s) {
  return String(s || '')
    .toUpperCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // saca acentos (Ñ -> N también)
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function moneda(n) {
  return '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre',
  'octubre', 'noviembre', 'diciembre'];

module.exports = {
  numeroALetras, periodoSemana, viernesActual, sumarDias, diaSemana, parseFechaPlanilla,
  fechaCorta, fechaLarga, hoyAR, normalizarNombre, moneda, MESES,
};
