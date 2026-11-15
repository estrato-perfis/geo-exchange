// Conferências que o JSON Schema não consegue fazer sozinho.
// Cada função recebe o objeto do arquivo (mesmo malformado) e devolve [{caminho, mensagem}].
// Um item com nivel: 'aviso' é aviso, não erro: o arquivo continua válido (index.js separa os dois).
// Nenhuma lança erro: o que não tem o tipo esperado é pulado (o schema já reclama dele).

import {latlonParaUtm, utmParaLatlon} from './vendor/utm.js';
import {caminhoDe} from './mensagens.js';

/** Limites do formato (P9) que valem fora do schema. */
export const LIMITES = {
  bytesArquivo: 5 * 1024 * 1024,
  caracteresTexto: 10000,
};

/** Tolerância, em metros, entre native_xy e a geometry. */
export const TOLERANCIA_XY_M = 1.0;

/** Caixa larga em volta do Brasil (longitude e latitude, graus), para reconhecer coordenada implausível. */
export const CAIXA_BRASIL = {lonMin: -75, lonMax: -28, latMin: -35, latMax: 6};

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);
const erro = (partes, mensagem) => ({caminho: caminhoDe(partes), mensagem});
const aviso = (partes, mensagem) => ({caminho: caminhoDe(partes), mensagem, nivel: 'aviso'});
const chaveOrigem = (o) => (ehObjeto(o) && typeof o.app === 'string' && typeof o.id === 'string' ? `${o.app}/${o.id}` : null);
const fmt = (v) => (ehNumero(v) ? String(Math.round(v * 1000) / 1000) : String(v));

const features = (doc) => lista(doc?.features).map((f, i) => ({f, i, p: ehObjeto(f?.properties) ? f.properties : null}));

// ---------------------------------------------------------------- 1. Pares origin únicos (P4)

/**
 * Identidade de cada bloco: features pelo origin; water_levels por poço + campanha + data e hora;
 * potentiometric_surfaces pela campanha; geophysics pelo tipo + ponto (SEV) ou linha (caminhamento).
 */
export function conferirOrigensUnicas(doc) {
  const erros = [];
  const repetidos = (itens, rotulo) => {
    const vistos = new Map();
    for (const {chave, partes} of itens) {
      if (chave === null) continue;
      if (vistos.has(chave)) {
        erros.push(erro(partes, `${rotulo} ${chave} repetido: já apareceu em ${caminhoDe(vistos.get(chave))}. Cada registro tem identidade única no arquivo (P4)`));
      } else vistos.set(chave, partes);
    }
  };
  repetidos(
    features(doc).map(({p, i}) => ({chave: chaveOrigem(p?.origin), partes: ['features', i, 'properties', 'origin']})),
    'origin',
  );
  repetidos(
    lista(doc?.water_levels).map((l, i) => {
      const poco = chaveOrigem(l?.point);
      const camp = chaveOrigem(l?.campaign?.origin);
      return {chave: poco && camp && typeof l.measured_at === 'string' ? `${poco} + ${camp} + ${l.measured_at}` : null, partes: ['water_levels', i]};
    }),
    'leitura (poço + campanha + data e hora)',
  );
  repetidos(
    lista(doc?.potentiometric_surfaces).map((s, i) => ({chave: chaveOrigem(s?.campaign?.origin), partes: ['potentiometric_surfaces', i, 'campaign']})),
    'mapa potenciométrico da campanha',
  );
  repetidos(
    lista(doc?.geophysics).map((g, i) => {
      const alvo = g?.kind === 'ert_2d' ? chaveOrigem(g?.line) : chaveOrigem(g?.point);
      return {chave: alvo && typeof g.kind === 'string' ? `${g.kind} de ${alvo}` : null, partes: ['geophysics', i]};
    }),
    'geofísica',
  );
  return erros;
}

// ---------------------------------------------------------------- 2 e 3. Topo < base e camadas sem sobreposição

function conferirCamadas(camadas, partesBase, rotulo, {baseNulaNoFim = false} = {}) {
  const erros = [];
  const validas = [];
  camadas.forEach((c, i) => {
    if (!ehObjeto(c) || !ehNumero(c.top_m)) return;
    const partes = [...partesBase, i];
    if (c.bottom_m === null && baseNulaNoFim) {
      if (i !== camadas.length - 1) erros.push(erro(partes, `${rotulo}: só a última camada (o semiespaço) pode ter bottom_m nulo`));
      validas.push({top: c.top_m, bottom: Infinity, partes});
      return;
    }
    if (!ehNumero(c.bottom_m)) return;
    if (!(c.top_m < c.bottom_m)) {
      erros.push(erro(partes, `${rotulo}: o topo (${fmt(c.top_m)} m) deveria ser menor que a base (${fmt(c.bottom_m)} m)`));
      return;
    }
    validas.push({top: c.top_m, bottom: c.bottom_m, partes});
  });
  const ordenadas = [...validas].sort((a, b) => a.top - b.top);
  for (let k = 1; k < ordenadas.length; k++) {
    const antes = ordenadas[k - 1];
    const agora = ordenadas[k];
    if (agora.top < antes.bottom - 1e-9) {
      erros.push(erro(agora.partes, `${rotulo}: a camada de ${fmt(agora.top)} m se sobrepõe à de ${caminhoDe(antes.partes)} (que vai até ${fmt(antes.bottom)} m)`));
    }
  }
  return erros;
}

function conferirTrecho(trecho, partes, rotulo, profundidadeFinal) {
  if (!ehObjeto(trecho) || !ehNumero(trecho.top_m) || !ehNumero(trecho.bottom_m)) return [];
  if (!(trecho.top_m < trecho.bottom_m)) {
    return [erro(partes, `${rotulo}: o topo (${fmt(trecho.top_m)} m) deveria ser menor que a base (${fmt(trecho.bottom_m)} m)`)];
  }
  if (ehNumero(profundidadeFinal) && trecho.bottom_m > profundidadeFinal + 0.005) {
    return [erro(partes, `${rotulo}: a base (${fmt(trecho.bottom_m)} m) passa da profundidade final do furo (${fmt(profundidadeFinal)} m)`)];
  }
  return [];
}

/** Topo menor que a base e camadas sem sobreposição: litologia, trechos da construção e camadas da SEV. */
export function conferirProfundidades(doc) {
  const erros = [];
  for (const {p, i} of features(doc)) {
    if (!p) continue;
    const base = ['features', i, 'properties'];
    const total = p.total_depth_m;
    const camadas = lista(p.lithology);
    erros.push(...conferirCamadas(camadas, [...base, 'lithology'], 'litologia'));
    if (ehNumero(total)) {
      camadas.forEach((c, k) => {
        if (ehObjeto(c) && ehNumero(c.bottom_m) && c.bottom_m > total + 0.005) {
          erros.push(erro([...base, 'lithology', k], `litologia: a base (${fmt(c.bottom_m)} m) passa da profundidade final do furo (${fmt(total)} m)`));
        }
      });
    }
    const cons = p.construction;
    if (ehObjeto(cons)) {
      for (const nome of ['screen', 'filter_pack', 'bentonite']) {
        erros.push(...conferirTrecho(cons[nome], [...base, 'construction', nome], nome, total));
      }
      if (ehNumero(cons.surface_seal_bottom_m) && ehNumero(total) && cons.surface_seal_bottom_m > total + 0.005) {
        erros.push(erro([...base, 'construction', 'surface_seal_bottom_m'], `selo de superfície: vai até ${fmt(cons.surface_seal_bottom_m)} m, além da profundidade final (${fmt(total)} m)`));
      }
    }
  }
  lista(doc?.geophysics).forEach((g, i) => {
    if (g?.kind === 'sev_1d') {
      erros.push(...conferirCamadas(lista(g.layers), ['geophysics', i, 'layers'], 'camada da SEV', {baseNulaNoFim: true}));
    }
  });
  return erros;
}

// ---------------------------------------------------------------- 4. Longitude e latitude plausíveis (P2)

function posicoes(geometria) {
  if (!ehObjeto(geometria)) return [];
  if (geometria.type === 'Point') return [{pos: geometria.coordinates, partes: ['coordinates']}];
  if (geometria.type === 'LineString') return lista(geometria.coordinates).map((pos, k) => ({pos, partes: ['coordinates', k]}));
  return [];
}

/** Longitude de -180 a 180 e latitude de -90 a 90: fora disso a coordenada é impossível (erro). */
const coordenadaValida = (pos) => Array.isArray(pos) && ehNumero(pos[0]) && ehNumero(pos[1]) && Math.abs(pos[0]) <= 180 && Math.abs(pos[1]) <= 90;

/**
 * Erro quando a coordenada é impossível; aviso (decisão G10, 14/11/2026) quando ela é válida mas cai fora da
 * caixa do Brasil, inclusive quando parece ter a longitude e a latitude trocadas. Cada produto pode recusar o
 * aviso na importação, se quiser.
 */
function conferirPosicao(pos, partes) {
  if (!Array.isArray(pos) || !ehNumero(pos[0]) || !ehNumero(pos[1])) return [];
  const [lon, lat] = pos;
  if (!coordenadaValida(pos)) {
    const utm = Math.abs(lon) > 1000 || Math.abs(lat) > 1000;
    return [erro(partes, utm
      ? `coordenada [${fmt(lon)}, ${fmt(lat)}] não é longitude e latitude: parece UTM. A geometry vai em graus WGS 84; o UTM vai em native_xy (P2)`
      : `coordenada [${fmt(lon)}, ${fmt(lat)}] impossível: a longitude vai de -180 a 180 e a latitude, de -90 a 90`)];
  }
  const c = CAIXA_BRASIL;
  const dentro = (x, y) => x >= c.lonMin && x <= c.lonMax && y >= c.latMin && y <= c.latMax;
  if (dentro(lon, lat)) return [];
  if (dentro(lat, lon)) {
    return [aviso(partes, `coordenada [${fmt(lon)}, ${fmt(lat)}]: a longitude e a latitude parecem trocadas. No GeoJSON a ordem é [longitude, latitude]`)];
  }
  return [aviso(partes, `coordenada [${fmt(lon)}, ${fmt(lat)}] fora da área do Brasil (longitude ${c.lonMin} a ${c.lonMax}, latitude ${c.latMin} a ${c.latMax}); confira se está certa`)];
}

/** A geometry dos pontos, das linhas e das isolinhas está em longitude e latitude válidas (erro) e no Brasil (aviso). */
export function conferirCoordenadas(doc) {
  const erros = [];
  for (const {f, i} of features(doc)) {
    for (const {pos, partes} of posicoes(f?.geometry)) erros.push(...conferirPosicao(pos, ['features', i, 'geometry', ...partes]));
  }
  lista(doc?.potentiometric_surfaces).forEach((s, i) => {
    lista(s?.contours?.features).forEach((f, j) => {
      for (const {pos, partes} of posicoes(f?.geometry)) {
        erros.push(...conferirPosicao(pos, ['potentiometric_surfaces', i, 'contours', 'features', j, 'geometry', ...partes]));
      }
    });
  });
  return erros;
}

// ---------------------------------------------------------------- 5. native_xy bate com a geometry

/** Fuso e hemisfério de um EPSG de SIRGAS 2000 / UTM (31978 a 31985 no sul, 31972 a 31976 no norte), ou null. */
export function fusoDoEpsg(epsg) {
  if (epsg >= 31978 && epsg <= 31985) return {fuso: epsg - 31978 + 18, hemisferio: 'S'};
  if (epsg >= 31972 && epsg <= 31976) return {fuso: epsg - 31972 + 18, hemisferio: 'N'};
  return null;
}

/**
 * Distância, em metros, entre native_xy e a posição [lon, lat], ou null se o EPSG não for conferível.
 * Confere SIRGAS 2000 / UTM e as geográficas SIRGAS 2000 (4674) e WGS 84 (4326), que diferem por centímetros.
 * Pendência: trocar a conversão pela sirgas2000-utm (D7) quando ela estiver publicada.
 */
export function distanciaNativa(nativo, pos) {
  const [lon, lat] = pos;
  const z = fusoDoEpsg(nativo.epsg);
  if (z) {
    const utm = latlonParaUtm(lat, lon, z.fuso, z.hemisferio);
    return Math.hypot(utm.e - nativo.x, utm.n - nativo.y);
  }
  if (nativo.epsg === 4674 || nativo.epsg === 4326) {
    const m = 111320;
    return Math.hypot((nativo.x - lon) * m * Math.cos((lat * Math.PI) / 180), (nativo.y - lat) * m);
  }
  return null;
}

/** native_xy (UTM SIRGAS 2000 ou geográfica) bate com a geometry dentro da tolerância. Na linha, com o início dela. */
export function conferirNativoXy(doc) {
  const erros = [];
  for (const {f, p, i} of features(doc)) {
    const nativo = p?.native_xy;
    if (!ehObjeto(nativo) || !ehNumero(nativo.x) || !ehNumero(nativo.y) || !Number.isInteger(nativo.epsg)) continue;
    const g = f?.geometry;
    const pos = g?.type === 'Point' ? g.coordinates : g?.type === 'LineString' ? lista(g.coordinates)[0] : null;
    // Coordenada impossível já é erro em conferirCoordenadas; aqui ela daria um segundo erro, sem informação nova.
    // A coordenada fora do Brasil (só aviso) é conferida: se native_xy não bate com ela, isso é erro.
    if (!coordenadaValida(pos)) continue;
    const d = distanciaNativa(nativo, pos);
    if (d !== null && d > TOLERANCIA_XY_M) {
      erros.push(erro(['features', i, 'properties', 'native_xy'], `native_xy (EPSG ${nativo.epsg}) fica a ${(Math.round(d * 100) / 100).toFixed(2)} m da geometry; a tolerância é ${TOLERANCIA_XY_M} m. Confira o fuso, o EPSG e a conversão`));
    }
  }
  return erros;
}

// ---------------------------------------------------------------- Extras: referências, malha do caminhamento, P8 e P9

/** Leituras, mapas e geofísica apontam para pontos que estão em features, e do tipo certo. */
export function conferirReferencias(doc) {
  const erros = [];
  const tipos = new Map();
  for (const {p} of features(doc)) {
    const k = chaveOrigem(p?.origin);
    if (k) tipos.set(k, p.kind);
  }
  const conferir = (origem, partes, aceitos, rotulo) => {
    const k = chaveOrigem(origem);
    if (!k) return;
    if (!tipos.has(k)) erros.push(erro(partes, `${rotulo} aponta para ${k}, que não está em features`));
    else if (aceitos && !aceitos.includes(tipos.get(k))) {
      erros.push(erro(partes, `${rotulo} aponta para ${k}, que é do tipo "${tipos.get(k)}"; esperado ${aceitos.join(' ou ')}`));
    }
  };
  lista(doc?.water_levels).forEach((l, i) => conferir(l?.point, ['water_levels', i, 'point'], null, 'a leitura de N.A.'));
  lista(doc?.potentiometric_surfaces).forEach((s, i) => {
    for (const campo of ['wells_used', 'wells_excluded']) {
      lista(s?.[campo]).forEach((o, k) => conferir(o, ['potentiometric_surfaces', i, campo, k], null, `o poço de ${campo}`));
    }
  });
  lista(doc?.geophysics).forEach((g, i) => {
    if (g?.kind === 'sev_1d') conferir(g.point, ['geophysics', i, 'point'], ['sev'], 'a SEV');
    if (g?.kind === 'ert_2d') conferir(g.line, ['geophysics', i, 'line'], ['ert_line'], 'o caminhamento');
  });
  return erros;
}

const crescente = (v) => v.every((x, k) => k === 0 || (ehNumero(x) && ehNumero(v[k - 1]) && x > v[k - 1]));

/** A malha do ert_2d fecha: bordas crescentes, rho com (z_edges - 1) linhas de (x_edges - 1) células. */
export function conferirMalhaErt(doc) {
  const erros = [];
  lista(doc?.geophysics).forEach((g, i) => {
    if (g?.kind !== 'ert_2d' || !ehObjeto(g.model)) return;
    const {x_edges: xs, z_edges: zs, rho, surface_elevation: cotas} = g.model;
    const base = ['geophysics', i, 'model'];
    if (!Array.isArray(xs) || !Array.isArray(zs) || !Array.isArray(rho)) return;
    if (!crescente(xs)) erros.push(erro([...base, 'x_edges'], 'x_edges deveria ser crescente'));
    if (!crescente(zs)) erros.push(erro([...base, 'z_edges'], 'z_edges deveria ser crescente (profundidade positiva para baixo)'));
    if (rho.length !== zs.length - 1) {
      erros.push(erro([...base, 'rho'], `rho tem ${rho.length} linhas; esperado ${zs.length - 1} (uma por camada entre z_edges)`));
    }
    rho.forEach((linha, k) => {
      if (Array.isArray(linha) && linha.length !== xs.length - 1) {
        erros.push(erro([...base, 'rho', k], `a linha tem ${linha.length} células; esperado ${xs.length - 1} (uma por intervalo entre x_edges)`));
      }
    });
    if (Array.isArray(cotas) && cotas.length > 0 && cotas.length !== xs.length) {
      erros.push(erro([...base, 'surface_elevation'], `surface_elevation tem ${cotas.length} valores; esperado ${xs.length} (um por borda x)`));
    }
  });
  return erros;
}

/** P8 e P9 em todo o arquivo, inclusive nos campos desconhecidos: sem arquivo embutido (data:) e sem texto gigante. */
export function conferirConteudo(doc) {
  const erros = [];
  const pilha = [{v: doc, partes: []}];
  while (pilha.length > 0 && erros.length < 50) {
    const {v, partes} = pilha.pop();
    if (typeof v === 'string') {
      if (/^\s*data:/i.test(v)) erros.push(erro(partes, 'arquivo embutido (data:) não vai no .geo.json: sem fotos nem logo (P8)'));
      else if (v.length > LIMITES.caracteresTexto) erros.push(erro(partes, `texto com ${v.length} caracteres; o limite é ${LIMITES.caracteresTexto} (P9)`));
    } else if (Array.isArray(v)) {
      for (let k = v.length - 1; k >= 0; k--) if (v[k] !== null && typeof v[k] !== 'number') pilha.push({v: v[k], partes: [...partes, k]});
    } else if (ehObjeto(v)) {
      for (const [k, x] of Object.entries(v).reverse()) if (x !== null && typeof x !== 'number' && typeof x !== 'boolean') pilha.push({v: x, partes: [...partes, k]});
    }
  }
  return erros;
}

export const CONFERENCIAS = [
  conferirOrigensUnicas,
  conferirProfundidades,
  conferirCoordenadas,
  conferirNativoXy,
  conferirReferencias,
  conferirMalhaErt,
  conferirConteudo,
];
