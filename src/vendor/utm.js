// Cópia da biblioteca geotecnia-br (MIT), em geotecnia-br/js/src/utm.js.
// Não edite aqui: rode node scripts/sincronizar-geotecnia.mjs depois de mudar a biblioteca.
// UTM SIRGAS 2000 (elipsoide GRS80) <-> latitude e longitude, pela série de Krüger até n^4.
// O erro da série dentro do fuso é de ordem de nanômetros. Sem dependências.

const A = 6378137.0;
const F = 1 / 298.257222101;
const K0 = 0.9996;
const E0 = 500000.0;
const N0_SUL = 10000000.0;

const n = F / (2 - F);
const AA = (A / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
const ALFA = [
  n / 2 - (2 * n ** 2) / 3 + (5 * n ** 3) / 16 + (41 * n ** 4) / 180,
  (13 * n ** 2) / 48 - (3 * n ** 3) / 5 + (557 * n ** 4) / 1440,
  (61 * n ** 3) / 240 - (103 * n ** 4) / 140,
  (49561 * n ** 4) / 161280,
];
const BETA = [
  n / 2 - (2 * n ** 2) / 3 + (37 * n ** 3) / 96 - n ** 4 / 360,
  n ** 2 / 48 + n ** 3 / 15 - (437 * n ** 4) / 1440,
  (17 * n ** 3) / 480 - (37 * n ** 4) / 840,
  (4397 * n ** 4) / 161280,
];
const DELTA = [
  2 * n - (2 * n ** 2) / 3 - 2 * n ** 3 + (116 * n ** 4) / 45,
  (7 * n ** 2) / 3 - (8 * n ** 3) / 5 - (227 * n ** 4) / 45,
  (56 * n ** 3) / 15 - (136 * n ** 4) / 35,
  (4279 * n ** 4) / 630,
];

const rad = (g) => (g * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

function hemisferioValido(h) {
  const x = String(h).trim().toUpperCase().slice(0, 1);
  if (x !== 'N' && x !== 'S') throw new Error('Hemisfério deve ser N ou S.');
  return x;
}

/** Número do fuso UTM (1 a 60) pela longitude em graus (-180 a 180). */
export function fusoUtm(longitude) {
  if (!(longitude >= -180 && longitude <= 180)) throw new Error('Longitude fora de -180 a 180.');
  return Math.min(60, Math.floor((longitude + 180) / 6) + 1);
}

/** Longitude do meridiano central do fuso, em graus. */
export function meridianoCentral(fuso) {
  return fuso * 6 - 183;
}

/**
 * Código EPSG de "SIRGAS 2000 / UTM zone NN" (18S a 25S: 31978 a 31985; 18N a 22N: 31972 a 31976).
 * Lança erro para fusos que o SIRGAS 2000 não define no EPSG.
 */
export function epsgSirgas2000Utm(fuso, hemisferio) {
  const h = hemisferioValido(hemisferio);
  if (h === 'S' && fuso >= 18 && fuso <= 25) return 31978 + (fuso - 18);
  if (h === 'N' && fuso >= 18 && fuso <= 22) return 31972 + (fuso - 18);
  throw new Error(`Não há código EPSG de SIRGAS 2000 / UTM para o fuso ${fuso}${h}.`);
}

/**
 * Latitude e longitude (graus) -> UTM. Sem fuso/hemisfério, usa os da própria coordenada.
 * @returns {{e: number, n: number, fuso: number, hemisferio: string, epsg: number|null}}
 */
export function latlonParaUtm(latitude, longitude, fuso = null, hemisferio = null) {
  if (!(latitude >= -90 && latitude <= 90)) throw new Error('Latitude fora de -90 a 90.');
  const z = fuso ?? fusoUtm(longitude);
  const h = hemisferio !== null && hemisferio !== undefined ? hemisferioValido(hemisferio) : latitude < 0 ? 'S' : 'N';
  let lam = rad(longitude - meridianoCentral(z));
  if (lam > Math.PI) lam -= 2 * Math.PI;
  else if (lam < -Math.PI) lam += 2 * Math.PI;
  const fi = rad(latitude);
  const raiz = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(Math.atanh(Math.sin(fi)) - raiz * Math.atanh(raiz * Math.sin(fi)));
  const xi1 = Math.atan2(t, Math.cos(lam));
  const eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let xi = xi1;
  let eta = eta1;
  ALFA.forEach((a, i) => {
    const j = i + 1;
    xi += a * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += a * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  });
  let epsg = null;
  try { epsg = epsgSirgas2000Utm(z, h); } catch { epsg = null; }
  return {e: E0 + K0 * AA * eta, n: (h === 'S' ? N0_SUL : 0) + K0 * AA * xi, fuso: z, hemisferio: h, epsg};
}

/** UTM -> {latitude, longitude} em graus. */
export function utmParaLatlon(e, nn, fuso, hemisferio) {
  const h = hemisferioValido(hemisferio);
  const eta = (e - E0) / (K0 * AA);
  const xi = (nn - (h === 'S' ? N0_SUL : 0)) / (K0 * AA);
  let xi1 = xi;
  let eta1 = eta;
  BETA.forEach((b, i) => {
    const j = i + 1;
    xi1 -= b * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= b * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  });
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let fi = chi;
  DELTA.forEach((d, i) => { fi += d * Math.sin(2 * (i + 1) * chi); });
  const lam = Math.atan2(Math.sinh(eta1), Math.cos(xi1));
  return {latitude: deg(fi), longitude: meridianoCentral(fuso) + deg(lam)};
}
