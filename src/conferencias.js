// Conferências que o JSON Schema não consegue fazer sozinho.
// Cada função recebe o objeto do arquivo (mesmo malformado) e devolve [{caminho, mensagem}].
// Um item com nivel: 'aviso' é aviso, não erro: o arquivo continua válido (index.js separa os dois).
// Nenhuma lança erro: o que não tem o tipo esperado é pulado (o schema já reclama dele).

import {latlonParaUtm, utmParaLatlon} from './vendor/utm.js';
import {caminhoDe, mensagemCampoProibido} from './mensagens.js';

/** Limites do formato (P9) que valem fora do schema. */
export const LIMITES = {
  bytesArquivo: 5 * 1024 * 1024,
  /** 1.1: um arquivo com resultados de laboratório (results) pode ir até 10 MB. */
  bytesArquivoComResultados: 10 * 1024 * 1024,
  caracteresTexto: 10000,
};

/** P8: nomes de campo que não podem ir em nenhum nível do arquivo (os mesmos do schema). */
export const CAMPOS_PROIBIDOS = [
  'photo', 'photos', 'foto', 'fotos', 'image', 'images', 'imagem', 'imagens', 'logo', 'logotipo', 'signature',
  'assinatura', 'technician', 'technician_name', 'tecnico', 'responsavel_tecnico', 'responsible', 'crea', 'cft', 'art',
  'professional_registration', 'registro_profissional',
];

/** P10 (1.1): nomes de campo de julgamento, recusados em samples, results e hydraulic_tests. O arquivo leva medição. */
export const CAMPOS_DE_JULGAMENTO = [
  'exceeds', 'exceeded', 'exceedance', 'compliant', 'compliance', 'conforme', 'conformidade', 'excede', 'excedeu',
  'excedencia', 'contaminado', 'contaminated', 'approved', 'aprovado', 'limit', 'limite', 'guideline',
  'guideline_value', 'valor_orientador', 'risk', 'risco',
];

/** Versão menor declarada em geo_exchange.version (1.0.x → 0, 1.1.x → 1). Sem versão legível, 0. */
export function versaoMenor(doc) {
  const v = doc?.geo_exchange?.version;
  const m = /^1\.(0|[1-9][0-9]*)\./.exec(typeof v === 'string' ? v : '');
  return m ? Number(m[1]) : 0;
}

const POCOS = ['borehole', 'monitoring_well', 'vapor_well', 'piezometer', 'supply_well'];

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
/** Regra que a 1.1 endureceu: erro num arquivo 1.1 ou mais; aviso num arquivo 1.0 (P7, sem quebrar o que já foi gravado). */
const endurecida = (doc) => (versaoMenor(doc) >= 1 ? erro : aviso);
/** O mesmo instante, em qualquer fuso (1.1): "09:10-03:00" e "12:10Z" são a mesma hora. */
const instante = (t) => {
  const ms = typeof t === 'string' ? Date.parse(t) : NaN;
  return Number.isFinite(ms) ? String(ms) : null;
};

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
  // 1.1: a mesma leitura escrita em outro fuso (mesmo instante) também é repetição.
  const porInstante = new Map();
  lista(doc?.water_levels).forEach((l, i) => {
    const poco = chaveOrigem(l?.point);
    const camp = chaveOrigem(l?.campaign?.origin);
    const t = instante(l?.measured_at);
    if (!poco || !camp || t === null) return;
    const chave = `${poco} + ${camp} + ${t}`;
    const antes = porInstante.get(chave);
    if (antes && antes.texto !== l.measured_at) {
      erros.push(endurecida(doc)(['water_levels', i], `leitura repetida: mesmo poço, campanha e instante de ${caminhoDe(antes.partes)} (${antes.texto} e ${l.measured_at} são a mesma hora em fusos diferentes)`));
    } else if (!antes) porInstante.set(chave, {texto: l.measured_at, partes: ['water_levels', i]});
  });
  repetidos(
    lista(doc?.potentiometric_surfaces).map((s, i) => {
      const camp = chaveOrigem(s?.campaign?.origin);
      const unidade = typeof s?.aquifer_unit === 'string' ? ` / ${s.aquifer_unit}` : '';
      return {chave: camp ? `${camp}${unidade}` : null, partes: ['potentiometric_surfaces', i, 'campaign']};
    }),
    'mapa potenciométrico da campanha',
  );
  repetidos(
    lista(doc?.geophysics).map((g, i) => {
      const alvo = g?.kind === 'ert_2d' ? chaveOrigem(g?.line) : chaveOrigem(g?.point);
      const data = g?.kind === 'ert_2d' && typeof g.measured_at === 'string' ? ` em ${g.measured_at}` : '';
      return {chave: alvo && typeof g.kind === 'string' ? `${g.kind} de ${alvo}${data}` : null, partes: ['geophysics', i]};
    }),
    'geofísica',
  );
  // Blocos da 1.1.
  for (const [bloco, rotulo] of [['samples', 'amostra'], ['hydraulic_tests', 'ensaio'], ['obligations', 'prazo'], ['terrain_profiles', 'perfil do terreno']]) {
    repetidos(lista(doc?.[bloco]).map((x, i) => ({chave: chaveOrigem(x?.origin), partes: [bloco, i, 'origin']})), `${rotulo} (origin)`);
  }
  repetidos(
    lista(doc?.results).map((r, i) => {
      const amostra = chaveOrigem(r?.sample);
      const par = ehObjeto(r?.parameter) ? (r.parameter.cas || r.parameter.name) : null;
      if (!amostra || typeof par !== 'string' || typeof r.source !== 'string') return {chave: null, partes: ['results', i]};
      return {chave: `${amostra} + ${par} + ${r.fraction ?? ''} + ${r.expressed_as ?? ''} + ${r.source}`, partes: ['results', i]};
    }),
    'resultado (amostra + parâmetro + fração + expressão + origem)',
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

/**
 * Fuso e hemisfério de um EPSG de SIRGAS 2000 / UTM, ou null: 31965 a 31976 no norte (fusos 11N a 22N) e 31977 a
 * 31985 no sul (17S a 25S). Os fusos do Brasil (31972 a 31976 e 31978 a 31985) são conferidos desde a 1.0;
 * os outros (31965 a 31971 e 31977), a partir da 1.1 (marcados com desde11).
 */
export function fusoDoEpsg(epsg) {
  if (epsg >= 31978 && epsg <= 31985) return {fuso: epsg - 31978 + 18, hemisferio: 'S'};
  if (epsg >= 31972 && epsg <= 31976) return {fuso: epsg - 31972 + 18, hemisferio: 'N'};
  if (epsg === 31977) return {fuso: 17, hemisferio: 'S', desde11: true};
  if (epsg >= 31965 && epsg <= 31971) return {fuso: epsg - 31965 + 11, hemisferio: 'N', desde11: true};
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
    const partes = ['features', i, 'properties', 'native_xy'];
    if (d === null) {
      // 1.1: EPSG fora do que o validador sabe conferir vira aviso (no 1.0 continua em silêncio).
      if (versaoMenor(doc) >= 1) erros.push(aviso(partes, `EPSG ${nativo.epsg} não conferido: o validador só confere SIRGAS 2000 / UTM (31965 a 31985) e as geográficas 4674 e 4326`));
      continue;
    }
    if (d > TOLERANCIA_XY_M) {
      const quem = fusoDoEpsg(nativo.epsg)?.desde11 ? endurecida(doc) : erro;
      erros.push(quem(partes, `native_xy (EPSG ${nativo.epsg}) fica a ${(Math.round(d * 100) / 100).toFixed(2)} m da geometry; a tolerância é ${TOLERANCIA_XY_M} m. Confira o fuso, o EPSG e a conversão`));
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
  // P11 (1.1): toda referência aponta para o tipo certo. O tipo errado nas leituras e nos mapas, que o 1.0 não
  // conferia, é aviso num arquivo 1.0 e erro num 1.1; nos blocos novos é sempre erro.
  const conferir = (origem, partes, aceitos, rotulo, nivelTipo = erro) => {
    const k = chaveOrigem(origem);
    if (!k) return;
    if (!tipos.has(k)) erros.push(erro(partes, `${rotulo} aponta para ${k}, que não está em features`));
    else if (aceitos && !aceitos.includes(tipos.get(k))) {
      erros.push(nivelTipo(partes, `${rotulo} aponta para ${k}, que é do tipo "${tipos.get(k)}"; esperado ${aceitos.join(' ou ')}`));
    }
  };
  const nivelAntigo = endurecida(doc);
  lista(doc?.water_levels).forEach((l, i) => conferir(l?.point, ['water_levels', i, 'point'], POCOS, 'a leitura de N.A.', nivelAntigo));
  lista(doc?.potentiometric_surfaces).forEach((s, i) => {
    for (const campo of ['wells_used', 'wells_excluded']) {
      lista(s?.[campo]).forEach((o, k) => conferir(o, ['potentiometric_surfaces', i, campo, k], POCOS, `o poço de ${campo}`, nivelAntigo));
    }
  });
  lista(doc?.geophysics).forEach((g, i) => {
    if (g?.kind === 'sev_1d') conferir(g.point, ['geophysics', i, 'point'], ['sev'], 'a SEV');
    if (g?.kind === 'ert_2d') conferir(g.line, ['geophysics', i, 'line'], ['ert_line'], 'o caminhamento');
  });
  lista(doc?.samples).forEach((a, i) => conferir(a?.point, ['samples', i, 'point'], [...POCOS, 'sample_point'], 'a amostra'));
  lista(doc?.hydraulic_tests).forEach((t, i) => conferir(t?.point, ['hydraulic_tests', i, 'point'], POCOS, 'o ensaio hidráulico'));
  lista(doc?.obligations).forEach((o, i) => lista(o?.points).forEach((pt, k) => conferir(pt, ['obligations', i, 'points', k], null, 'o prazo')));
  lista(doc?.terrain_profiles).forEach((t, i) => {
    if (t?.line) conferir(t.line, ['terrain_profiles', i, 'line'], ['ert_line'], 'o perfil do terreno');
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
    const carga = g.model.chargeability;
    if (Array.isArray(carga)) {
      const mesmaMalha = carga.length === rho.length && carga.every((linha, k) => Array.isArray(linha) && Array.isArray(rho[k]) && linha.length === rho[k].length);
      if (!mesmaMalha) erros.push(erro([...base, 'chargeability'], 'chargeability deveria ter a mesma malha de rho (mesmo número de linhas e de células)'));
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

// ---------------------------------------------------------------- 1.1: P8 em profundidade, P10 e os blocos novos

/** Percorre os objetos de um valor e chama visitar(objeto, partes) em cada um. */
function cadaObjeto(raiz, partesRaiz, visitar) {
  const pilha = [{v: raiz, partes: partesRaiz}];
  let passos = 0;
  while (pilha.length > 0 && passos++ < 200000) {
    const {v, partes} = pilha.pop();
    if (Array.isArray(v)) {
      for (let k = v.length - 1; k >= 0; k--) if (v[k] !== null && typeof v[k] === 'object') pilha.push({v: v[k], partes: [...partes, k]});
    } else if (ehObjeto(v)) {
      visitar(v, partes);
      for (const [k, x] of Object.entries(v).reverse()) if (x !== null && typeof x === 'object') pilha.push({v: x, partes: [...partes, k]});
    }
  }
}

/**
 * P8 em qualquer nível (1.1): campo proibido dentro de construction, lithology, geophysics, samples etc. também é
 * recusado. Erro num arquivo 1.1; aviso num 1.0 (lá o schema só confere o cabeçalho, as propriedades e as leituras).
 */
export function conferirCampoProibidoEmProfundidade(doc) {
  const erros = [];
  const nivel = endurecida(doc);
  cadaObjeto(doc, [], (obj, partes) => {
    for (const k of Object.keys(obj)) if (CAMPOS_PROIBIDOS.includes(k) && erros.length < 50) erros.push(nivel(partes, mensagemCampoProibido(k)));
  });
  return erros;
}

/** P10 (1.1): amostras, resultados e ensaios levam medição; nenhum campo de julgamento ("excede", "conforme", limite…). */
export function conferirJulgamento(doc) {
  const erros = [];
  for (const bloco of ['samples', 'results', 'hydraulic_tests']) {
    lista(doc?.[bloco]).forEach((item, i) => {
      cadaObjeto(item, [bloco, i], (obj, partes) => {
        for (const k of Object.keys(obj)) {
          if (CAMPOS_DE_JULGAMENTO.includes(k.toLowerCase())) {
            erros.push(erro(partes, `o campo "${k}" não pode ir no arquivo: ele leva a medição, nunca a comparação com norma ou o julgamento (P10). Cada produto compara com a sua base`));
          }
        }
      });
    });
  }
  return erros;
}

/** Amostras: trecho de profundidade e amostra original no arquivo. Resultados: amostra no arquivo e valor coerente. */
export function conferirAmostrasEResultados(doc) {
  const erros = [];
  const amostras = new Set(lista(doc?.samples).map((a) => chaveOrigem(a?.origin)).filter(Boolean));
  lista(doc?.samples).forEach((a, i) => {
    erros.push(...conferirTrecho(a?.depth, ['samples', i, 'depth'], 'profundidade da amostra', null));
    const pai = chaveOrigem(a?.parent_sample);
    if (pai && !amostras.has(pai)) erros.push(erro(['samples', i, 'parent_sample'], `a amostra original ${pai} não está em samples`));
  });
  lista(doc?.results).forEach((r, i) => {
    const amostra = chaveOrigem(r?.sample);
    if (amostra && !amostras.has(amostra)) erros.push(erro(['results', i, 'sample'], `o resultado aponta para a amostra ${amostra}, que não está em samples`));
    if ((r?.qualifier === '=' || r?.qualifier === '>') && !ehNumero(r?.value)) {
      erros.push(erro(['results', i, 'value'], `com qualifier "${r.qualifier}" o valor deveria ser um número`));
    }
    if (ehNumero(r?.ld) && ehNumero(r?.lq) && r.ld > r.lq) {
      erros.push(aviso(['results', i], `o LD (${fmt(r.ld)}) é maior que o LQ (${fmt(r.lq)}); confira`));
    }
  });
  return erros;
}

/** Ensaios hidráulicos: pelo menos um de K, T ou vazão específica; trecho ensaiado com topo menor que a base. */
export function conferirEnsaios(doc) {
  const erros = [];
  lista(doc?.hydraulic_tests).forEach((t, i) => {
    if (!ehObjeto(t)) return;
    if (!ehNumero(t.hydraulic_conductivity_m_s) && !ehNumero(t.transmissivity_m2_d) && !ehNumero(t.specific_capacity_m3_h_m)) {
      erros.push(erro(['hydraulic_tests', i], 'o ensaio precisa de pelo menos um resultado: hydraulic_conductivity_m_s, transmissivity_m2_d ou specific_capacity_m3_h_m'));
    }
    erros.push(...conferirTrecho(t.interval, ['hydraulic_tests', i, 'interval'], 'trecho ensaiado', null));
  });
  return erros;
}

/** Perfis do terreno: distâncias crescentes a partir do início. */
export function conferirPerfisDeTerreno(doc) {
  const erros = [];
  lista(doc?.terrain_profiles).forEach((t, i) => {
    const pts = lista(t?.points);
    for (let k = 1; k < pts.length; k++) {
      if (ehNumero(pts[k]?.distance_m) && ehNumero(pts[k - 1]?.distance_m) && !(pts[k].distance_m > pts[k - 1].distance_m)) {
        erros.push(erro(['terrain_profiles', i, 'points', k], `distance_m (${fmt(pts[k].distance_m)} m) deveria ser maior que a do ponto anterior (${fmt(pts[k - 1].distance_m)} m)`));
        break;
      }
    }
  });
  return erros;
}

/** O endereço do schema ainda com o marcador da organização: aviso (o schema público é estrato-perfis.github.io). */
export function conferirEnderecoDoSchema(doc) {
  const s = doc?.geo_exchange?.schema;
  if (typeof s === 'string' && s.includes('ORGANIZACAO')) {
    return [aviso(['geo_exchange', 'schema'], `o endereço do schema ainda tem o marcador ORGANIZACAO; o público é https://estrato-perfis.github.io/geo-exchange/schema/1.${versaoMenor(doc)}.json`)];
  }
  return [];
}

export const CONFERENCIAS = [
  conferirOrigensUnicas,
  conferirProfundidades,
  conferirCoordenadas,
  conferirNativoXy,
  conferirReferencias,
  conferirMalhaErt,
  conferirConteudo,
  conferirCampoProibidoEmProfundidade,
  conferirJulgamento,
  conferirAmostrasEResultados,
  conferirEnsaios,
  conferirPerfisDeTerreno,
  conferirEnderecoDoSchema,
];
