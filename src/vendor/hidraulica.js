// Cópia da biblioteca geotecnia-br (MIT), em geotecnia-br/js/src/hidraulica.js.
// Não edite aqui: rode node scripts/sincronizar-geotecnia.mjs depois de mudar a biblioteca.
// Carga hidráulica e gradiente por três poços. Tudo em metros.

const NOMES_CARDEAIS = ['Norte', 'Nordeste', 'Leste', 'Sudeste', 'Sul', 'Sudoeste', 'Oeste', 'Noroeste'];
// A altura do triângulo, dividida pelo maior lado, precisa passar disto: abaixo o plano fica instável.
export const RAZAO_MINIMA_TRIANGULO = 0.05;

/** Carga = cota da boca do poço - profundidade do nível d'água (ambas em metros, a profundidade medida da boca). */
export function cargaHidraulica(cotaBoca, profundidadeNa) {
  return cotaBoca - profundidadeNa;
}

/** Ponto cardeal mais próximo do azimute (0 = Norte, sentido horário). */
export function cardeal(azimute) {
  const a = ((azimute % 360) + 360) % 360;
  return NOMES_CARDEAIS[Math.floor(a / 45 + 0.5) % 8];
}

/**
 * Plano h = a + b*E + c*N pelas cargas de três poços.
 * @param {Array<[number, number, number]>} pocos Três trincas [e, n, h].
 * @returns {{gradiente: number, azimute: number|null, cardeal: string|null, inclinacaoE: number, inclinacaoN: number}}
 *   gradiente adimensional (m/m); azimute do fluxo em graus a partir do norte, sentido horário, de carga maior
 *   para menor (null se o gradiente é zero). Recusa poços alinhados ou coincidentes (lança erro).
 */
export function gradienteTresPocos(pocos) {
  if (!Array.isArray(pocos) || pocos.length !== 3) throw new Error('Informe exatamente três poços [e, n, h].');
  const [[e1, n1, h1], [e2, n2, h2], [e3, n3, h3]] = pocos;
  // Centraliza no primeiro poço: UTM tem números grandes e a conta perderia casas.
  const x2 = e2 - e1, y2 = n2 - n1, x3 = e3 - e1, y3 = n3 - n1;
  const det = x2 * y3 - x3 * y2;
  const maior = Math.max(Math.hypot(x2, y2), Math.hypot(x3, y3), Math.hypot(x3 - x2, y3 - y2));
  if (!(maior > 0) || Math.abs(det) / (maior * maior) < RAZAO_MINIMA_TRIANGULO) {
    throw new Error('Os três poços estão alinhados ou quase alinhados (ou dois coincidem): o plano fica instável. Use poços que formem um triângulo bem aberto.');
  }
  const d2 = h2 - h1, d3 = h3 - h1;
  const se = (d2 * y3 - d3 * y2) / det;
  const sn = (x2 * d3 - x3 * d2) / det;
  const gradiente = Math.hypot(se, sn);
  if (gradiente < 1e-12) return {gradiente: 0, azimute: null, cardeal: null, inclinacaoE: se, inclinacaoN: sn};
  const azimute = ((Math.atan2(-se, -sn) * 180) / Math.PI + 360) % 360;
  return {gradiente, azimute, cardeal: cardeal(azimute), inclinacaoE: se, inclinacaoN: sn};
}
