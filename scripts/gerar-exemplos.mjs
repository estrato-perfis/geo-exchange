// Gera os arquivos de exemplo em exemplos/. Todos os dados são FICTÍCIOS: nomes, coordenadas, camadas e medidas
// foram inventados e não representam nenhum local, cliente ou pessoa real. Não servem para projeto.
//
//   node scripts/gerar-exemplos.mjs
//
// As coordenadas são escolhidas em SIRGAS 2000 / UTM 22S (EPSG 31982), em Florianópolis (SC), e convertidas para
// longitude e latitude com a geotecnia-br (cópia em src/vendor). O gradiente usa o plano por três poços da mesma
// biblioteca, e as isolinhas são a interpolação linear no triângulo (tin_linear).
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {utmParaLatlon, latlonParaUtm} from '../src/vendor/utm.js';
import {gradienteTresPocos} from '../src/vendor/hidraulica.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = 'https://estrato-perfis.github.io/geo-exchange/schema/1.0.json';
const EPSG = 31982;
const FUSO = 22;

const arred = (v, casas) => Math.round(v * 10 ** casas) / 10 ** casas;
const uuid = (sufixo) => `00000000-0000-4000-8000-${sufixo.padStart(12, '0')}`;
const estrato = (sufixo) => ({app: 'estrato-perfis', id: uuid(sufixo)});

/** [lon, lat] com 7 casas (cerca de 1 cm) a partir do UTM 22S. */
function lonLat(e, n) {
  const {latitude, longitude} = utmParaLatlon(e, n, FUSO, 'S');
  return [arred(longitude, 7), arred(latitude, 7)];
}

function cabecalho(app, appVersion, exportadoEm, projeto) {
  return {
    schema: SCHEMA,
    version: '1.0.0',
    source: {app, app_version: appVersion, exported_at: exportadoEm, project: projeto},
    vertical_reference: 'local',
  };
}

const PROJETO_ESTRATO = {id: uuid('1'), name: 'Projeto demonstrativo', client: 'Cliente exemplo'};

/** Ponto do Estrato: guarda em UTM, então native_xy é a verdade e a geometry é a conversão. */
function pontoEstrato({sufixo, code, kind, e, n, z, date, extra}) {
  const origin = estrato(sufixo);
  return {
    type: 'Feature',
    id: `${origin.app}:${origin.id}`,
    geometry: {type: 'Point', coordinates: lonLat(e, n)},
    properties: {
      origin,
      code,
      kind,
      native_xy: {x: e, y: n, epsg: EPSG},
      z_ground_m: z,
      z_arbitrary: false,
      date,
      ...extra,
    },
  };
}

// ---------------------------------------------------------------- Furos e poços do Estrato

const PM01 = {sufixo: 'a1', code: 'PM-01', e: 741820.0, n: 6944710.0, z: 6.0};
const PM02 = {sufixo: 'a2', code: 'PM-02', e: 741890.0, n: 6944760.0, z: 6.8};
const PM03 = {sufixo: 'a3', code: 'PM-03', e: 741850.0, n: 6944640.0, z: 5.4};
const PM04 = {sufixo: 'a4', code: 'PM-04', e: 741935.0, n: 6944690.0, z: 6.1};

function pocoMonitoramento(p, {date, total, filtroTopo, litologia, na}) {
  return pontoEstrato({
    ...p,
    kind: 'monitoring_well',
    date,
    extra: {
      total_depth_m: total,
      construction: {
        bore_diameter_mm: 150,
        casing_diameter_mm: 50,
        screen: {top_m: filtroTopo, bottom_m: total},
        filter_pack: {top_m: arred(filtroTopo - 0.3, 2), bottom_m: total},
        bentonite: {top_m: arred(filtroTopo - 0.6, 2), bottom_m: arred(filtroTopo - 0.3, 2)},
        surface_seal_bottom_m: 0.2,
        drilling_method: 'Trado manual',
      },
      lithology: litologia,
      drilling_water_level: na === null ? null : {depth_m: na, kind: 'final'},
    },
  });
}

const camada = (top_m, bottom_m, material, description) => ({top_m, bottom_m, material, description, basis: 'observed'});

const LITOLOGIA_PM = [
  camada(0.0, 1.2, 'Aterro', 'Aterro argiloso marrom, com fragmentos de tijolo.'),
  camada(1.2, 2.6, 'Areia argilosa', 'Areia fina argilosa, cinza, úmida.'),
  camada(2.6, 4.0, 'Areia', 'Areia fina a média, esbranquiçada, bem selecionada, saturada.'),
];

const poco01 = pocoMonitoramento(PM01, {date: '2026-09-25', total: 4.0, filtroTopo: 1.5, litologia: LITOLOGIA_PM, na: 2.1});

const sondagem01 = pontoEstrato({
  sufixo: 'c1',
  code: 'SP-01',
  kind: 'borehole',
  e: 741865.4,
  n: 6944752.8,
  z: 6.6,
  date: '2026-09-23',
  extra: {
    total_depth_m: 10.45,
    construction: {
      bore_diameter_mm: 63.5,
      casing_diameter_mm: null,
      screen: null,
      filter_pack: null,
      bentonite: null,
      surface_seal_bottom_m: null,
      drilling_method: 'Percussão com circulação de água',
    },
    lithology: [
      camada(0.0, 1.0, 'Aterro', 'Aterro areno-argiloso, marrom.'),
      camada(1.0, 4.5, 'Argila siltosa', 'Argila siltosa mole, cinza escura, com matéria orgânica.'),
      camada(4.5, 8.2, 'Areia fina', 'Areia fina pouco compacta a medianamente compacta, cinza clara.'),
      camada(8.2, 10.45, 'Silte arenoso', 'Silte arenoso rijo, variegado (solo residual).'),
    ],
    drilling_water_level: {depth_m: 2.4, kind: 'initial'},
  },
});

function exemploFurosEPocos() {
  return {
    type: 'FeatureCollection',
    geo_exchange: cabecalho('estrato-perfis', '2026-11-14', '2026-11-14T10:22:00-03:00', PROJETO_ESTRATO),
    features: [poco01, sondagem01],
  };
}

// ---------------------------------------------------------------- Rede, campanha de N.A. e potenciométrico

const CAMPANHA = {origin: estrato('d1'), name: 'Campanha 1 (outubro de 2026)'};
const ALTURA_BOCA = 0.45;

function leitura(p, {hora, profundidade, status, motivo = null}) {
  const zRef = arred(p.z + ALTURA_BOCA, 3);
  const carga = profundidade === null ? null : arred(zRef - profundidade, 3);
  return {
    point: estrato(p.sufixo),
    campaign: CAMPANHA,
    measured_at: `2026-10-08T${hora}:00-03:00`,
    reference: 'top_of_casing',
    z_reference_m: zRef,
    depth_to_water_m: profundidade,
    head_m: carga,
    lnapl_thickness_m: null,
    head_corrected_m: null,
    lnapl_density: null,
    z_origin: 'leveling',
    sigma_z_m: 0.01,
    reading_kind: 'stabilized',
    status,
    excluded_reason: motivo,
  };
}

/** Isolinhas de carga no triângulo de três poços: interpolação linear nas arestas (tin_linear). */
function isolinhasNoTriangulo(pocos, intervalo) {
  const cargas = pocos.map((p) => p.h);
  const inicio = Math.ceil(Math.min(...cargas) / intervalo) * intervalo;
  const linhas = [];
  for (let h0 = inicio; h0 < Math.max(...cargas); h0 = arred(h0 + intervalo, 6)) {
    const pontos = [];
    for (let k = 0; k < 3; k++) {
      const a = pocos[k];
      const b = pocos[(k + 1) % 3];
      if ((a.h - h0) * (b.h - h0) < 0) {
        const t = (h0 - a.h) / (b.h - a.h);
        pontos.push(lonLat(a.e + t * (b.e - a.e), a.n + t * (b.n - a.n)));
      }
    }
    if (pontos.length === 2) {
      linhas.push({type: 'Feature', geometry: {type: 'LineString', coordinates: pontos}, properties: {head_m: arred(h0, 3), weak: false}});
    }
  }
  return linhas;
}

function exemploRedeECampanha() {
  const rede = [
    poco01,
    pocoMonitoramento(PM02, {date: '2026-09-25', total: 4.5, filtroTopo: 1.8, litologia: [
      camada(0.0, 1.5, 'Aterro', 'Aterro argiloso.'),
      camada(1.5, 4.5, 'Areia', 'Areia fina, cinza clara, saturada a partir de 2,6 m.'),
    ], na: 2.6}),
    pocoMonitoramento(PM03, {date: '2026-09-26', total: 3.8, filtroTopo: 1.4, litologia: [
      camada(0.0, 0.8, 'Aterro', 'Aterro arenoso.'),
      camada(0.8, 3.8, 'Areia argilosa', 'Areia argilosa, cinza, úmida a saturada.'),
    ], na: 2.0}),
    pocoMonitoramento(PM04, {date: '2026-09-26', total: 2.5, filtroTopo: 1.0, litologia: [
      camada(0.0, 2.5, 'Aterro', 'Aterro argiloso compacto.'),
    ], na: null}),
  ];
  const leituras = [
    leitura(PM01, {hora: '09:10', profundidade: 2.25, status: 'measured'}),
    leitura(PM02, {hora: '09:25', profundidade: 2.6, status: 'measured'}),
    leitura(PM03, {hora: '09:40', profundidade: 2.0, status: 'measured'}),
    leitura(PM04, {hora: '09:55', profundidade: null, status: 'dry', motivo: 'Poço seco na campanha: sem carga para interpolar.'}),
  ];
  const usados = [PM01, PM02, PM03].map((p, k) => ({...p, h: leituras[k].head_m}));
  const g = gradienteTresPocos(usados.map((p) => [p.e, p.n, p.h]));
  return {
    type: 'FeatureCollection',
    geo_exchange: cabecalho('estrato-perfis', '2026-11-14', '2026-11-14T10:30:00-03:00', PROJETO_ESTRATO),
    features: rede,
    water_levels: leituras,
    potentiometric_surfaces: [
      {
        campaign: CAMPANHA,
        method: 'tin_linear',
        contour_interval_m: 0.25,
        contours: {type: 'FeatureCollection', features: isolinhasNoTriangulo(usados, 0.25)},
        flow: {azimuth_deg: arred(g.azimute, 1), gradient: arred(g.gradiente, 5)},
        wells_used: usados.map((p) => estrato(p.sufixo)),
        wells_excluded: [estrato(PM04.sufixo)],
      },
    ],
  };
}

// ---------------------------------------------------------------- SEV e caminhamento do Rhoa

const RHOA_SEV = {app: 'rhoa-geo', id: 'sev-00000000-0000-4000-8000-0000000000b1'};
const RHOA_LINHA = {app: 'rhoa-geo', id: 'ert-00000000-0000-4000-8000-0000000000b2'};

// O Rhoa guarda só latitude e longitude: native_xy é nulo e a geometry é a verdade.
const sev01 = {
  type: 'Feature',
  id: `${RHOA_SEV.app}:${RHOA_SEV.id}`,
  geometry: {type: 'Point', coordinates: [-48.5495, -27.5995]},
  properties: {
    origin: RHOA_SEV,
    code: 'SEV-01',
    kind: 'sev',
    native_xy: null,
    z_ground_m: 6.5,
    z_arbitrary: false,
    date: '2026-10-02',
    array_type: 'Schlumberger',
    azimuth_deg: 45,
    equipment: 'Resistivímetro fictício R-100',
  },
};

const CAMADAS_SEV = [
  {top_m: 0.0, bottom_m: 1.8, rho_ohm_m: 420.0, lithology: 'Areia seca superficial'},
  {top_m: 1.8, bottom_m: 12.0, rho_ohm_m: 85.0, lithology: 'Areia argilosa saturada (aquífero poroso)'},
  {top_m: 12.0, bottom_m: null, rho_ohm_m: 1200.0, lithology: 'Embasamento cristalino alterado'},
];

function interpretacaoSev() {
  const acima = CAMADAS_SEV.filter((c) => c.bottom_m !== null);
  return {
    kind: 'sev_1d',
    point: RHOA_SEV,
    rms_pct: 3.2,
    engine: 'local',
    layers: CAMADAS_SEV.map((c) => ({...c, basis: 'interpreted_geophysics'})),
    curve_type: 'H',
    dar_zarrouk: {
      longitudinal_conductance_s: arred(acima.reduce((s, c) => s + (c.bottom_m - c.top_m) / c.rho_ohm_m, 0), 4),
      transverse_resistance_ohm_m2: arred(acima.reduce((s, c) => s + (c.bottom_m - c.top_m) * c.rho_ohm_m, 0), 1),
    },
    water_table_estimated_m: 1.8,
    max_investigation_depth_m: 25.0,
  };
}

function exemploRhoa() {
  // Linha de 235 m para leste (azimute 90°), a partir de um início em latitude e longitude.
  const inicio = [-48.5508, -27.5992];
  const utm = latlonParaUtm(inicio[1], inicio[0], FUSO, 'S');
  const comprimento = 235;
  const azimute = 90;
  const fim = utmParaLatlon(utm.e + comprimento * Math.sin((azimute * Math.PI) / 180), utm.n + comprimento * Math.cos((azimute * Math.PI) / 180), FUSO, 'S');
  const linha = {
    type: 'Feature',
    id: `${RHOA_LINHA.app}:${RHOA_LINHA.id}`,
    geometry: {type: 'LineString', coordinates: [inicio, [arred(fim.longitude, 7), arred(fim.latitude, 7)]]},
    properties: {
      origin: RHOA_LINHA,
      code: 'LT-01',
      kind: 'ert_line',
      native_xy: null,
      z_ground_m: 6.4,
      z_arbitrary: false,
      date: '2026-10-03',
      array_type: 'Dipolo-Dipolo',
      azimuth_deg: azimute,
      equipment: 'Resistivímetro fictício R-100',
    },
  };
  const xEdges = [0, 40, 80, 120, 160, 200, 235];
  const zEdges = [0, 2, 5, 10, 18, 30];
  const rho = [
    [380, 410, 450, 300, 260, 240],
    [120, 95, 90, 80, 70, 75],
    [60, 55, 40, 35, 45, 50],
    [150, 140, 90, 85, 160, 210],
    [900, 1100, 1000, 850, 1300, 1500],
  ];
  return {
    type: 'FeatureCollection',
    geo_exchange: cabecalho('rhoa-geo', '2026-11-14', '2026-11-14T11:05:00-03:00', {
      id: 'prj-00000000-0000-4000-8000-0000000000b0',
      name: 'Projeto demonstrativo',
      client: 'Cliente exemplo',
    }),
    features: [sev01, linha],
    geophysics: [
      interpretacaoSev(),
      {
        kind: 'ert_2d',
        line: RHOA_LINHA,
        rms_pct: 4.1,
        model: {x_edges: xEdges, z_edges: zEdges, rho, surface_elevation: [6.4, 6.5, 6.6, 6.5, 6.3, 6.2, 6.2]},
        depth_of_investigation_m: 28.0,
        method: 'occam',
      },
    ],
  };
}

// ---------------------------------------------------------------- Arquivo misto

function exemploMisto() {
  const PM05 = {sufixo: 'a5', code: 'PM-05', e: 741760.0, n: 6944800.0, z: 6.3};
  const poco05 = pocoMonitoramento(PM05, {date: '2026-10-01', total: 4.2, filtroTopo: 1.6, litologia: LITOLOGIA_PM.map((c) => ({...c, bottom_m: c.bottom_m === 4.0 ? 4.2 : c.bottom_m})), na: 2.3});
  // Um campo que o leitor 1.0 não conhece: ele precisa ser ignorado sem erro (P7).
  poco05.properties.campo_de_versao_futura = {exemplo: 'um leitor 1.0 ignora este campo'};
  const zRef = arred(PM05.z + ALTURA_BOCA, 3);
  const carga = arred(zRef - 2.42, 3);
  // A cópia da SEV veio do Rhoa: é somente leitura no Estrato (P5) e leva o link de volta.
  const copiaSev = {...sev01, properties: {...sev01.properties, links: {rhoa: 'https://rhoageo.com'}}};
  return {
    type: 'FeatureCollection',
    geo_exchange: cabecalho('estrato-perfis', '2026-11-14', '2026-11-14T14:00:00-03:00', PROJETO_ESTRATO),
    features: [poco05, copiaSev],
    water_levels: [
      {
        point: estrato(PM05.sufixo),
        campaign: {origin: estrato('d2'), name: 'Campanha 2 (novembro de 2026)'},
        measured_at: '2026-11-10T10:15:00-03:00',
        reference: 'top_of_casing',
        z_reference_m: zRef,
        depth_to_water_m: 2.42,
        head_m: carga,
        lnapl_thickness_m: 0.12,
        head_corrected_m: arred(carga + 0.12 * 0.8, 3),
        lnapl_density: 0.8,
        z_origin: 'gnss_rtk',
        sigma_z_m: 0.03,
        reading_kind: 'stabilized',
        status: 'free_product',
        excluded_reason: null,
      },
    ],
    potentiometric_surfaces: [],
    geophysics: [interpretacaoSev()],
    samples: [],
    results: [],
  };
}

// ---------------------------------------------------------------- Inválido de propósito

/** Cada erro abaixo é proposital; o teste confere a mensagem de cada um. */
function exemploInvalido() {
  const doc = exemploFurosEPocos();
  doc.geo_exchange.version = '2.0.0'; // versão maior fora da série 1
  const [poco, furo] = structuredClone(doc.features);
  poco.properties.kind = 'poco'; // tipo fora da lista
  poco.properties.lithology = [
    camada(0.0, 2.3, 'Aterro', 'Camada que se sobrepõe à seguinte.'),
    camada(2.0, 3.6, 'Areia', 'Começa antes do fim da anterior.'),
    camada(3.8, 3.7, 'Argila', 'Topo abaixo da base.'),
  ];
  poco.properties.native_xy = {...poco.properties.native_xy, x: poco.properties.native_xy.x + 50}; // 50 m fora
  poco.properties.fotos = ['foto-do-furo.jpg']; // P8
  poco.properties.links = {estrato: 'https://site-qualquer.example.com/furo'}; // P9
  furo.properties.origin = {...poco.properties.origin}; // origin repetido
  furo.geometry.coordinates = [furo.properties.native_xy.x, furo.properties.native_xy.y]; // UTM no lugar de longitude e latitude
  doc.features = [poco, furo];
  doc.water_levels = [
    {
      point: estrato('ff'), // poço que não está em features
      campaign: {origin: estrato('d9'), name: 'Campanha sem fuso'},
      measured_at: '2026-10-08T09:10', // sem fuso
      status: 'measured',
      depth_to_water_m: 2.1,
    },
  ];
  doc.geophysics = [
    {kind: 'sev_1d', point: estrato('a1'), layers: [{top_m: 0, bottom_m: null, rho_ohm_m: 100, basis: 'observed'}]}, // basis errado; aponta para um poço
  ];
  return doc;
}

// ---------------------------------------------------------------- Válido com aviso: ponto fora do Brasil

/**
 * Uma SEV fictícia na Patagônia argentina: a coordenada é válida, mas cai fora da caixa do Brasil.
 * Desde a decisão G10 (14/11/2026) isso é aviso, não erro: o arquivo é válido, e cada produto decide se aceita.
 * (Um ponto no Uruguai não serviria de exemplo: a caixa larga em volta do Brasil cobre o Uruguai inteiro.)
 */
function exemploAvisoForaDoBrasil() {
  const origin = {app: 'rhoa-geo', id: 'sev-00000000-0000-4000-8000-0000000000e1'};
  return {
    type: 'FeatureCollection',
    geo_exchange: cabecalho('rhoa-geo', '2026-11-14', '2026-11-14T15:00:00-03:00', {
      id: 'prj-00000000-0000-4000-8000-0000000000e0',
      name: 'Projeto demonstrativo fora do Brasil',
      client: 'Cliente exemplo',
    }),
    features: [
      {
        type: 'Feature',
        id: `${origin.app}:${origin.id}`,
        geometry: {type: 'Point', coordinates: [-71.3, -41.15]},
        properties: {
          origin,
          code: 'SEV-AR-01',
          kind: 'sev',
          native_xy: null,
          z_ground_m: 790.0,
          z_arbitrary: false,
          date: '2026-10-20',
          array_type: 'Schlumberger',
          azimuth_deg: 0,
          equipment: 'Resistivímetro fictício R-100',
        },
      },
    ],
    geophysics: [
      {
        kind: 'sev_1d',
        point: origin,
        rms_pct: 2.8,
        engine: 'local',
        layers: [
          {top_m: 0.0, bottom_m: 3.0, rho_ohm_m: 900.0, lithology: 'Cascalho seco', basis: 'interpreted_geophysics'},
          {top_m: 3.0, bottom_m: null, rho_ohm_m: 150.0, lithology: 'Sedimento glacial saturado', basis: 'interpreted_geophysics'},
        ],
        water_table_estimated_m: 3.0,
        max_investigation_depth_m: 20.0,
      },
    ],
  };
}

export function gerarExemplos() {
  return {
    'estrato-furos-e-pocos.geo.json': exemploFurosEPocos(),
    'estrato-rede-e-campanha.geo.json': exemploRedeECampanha(),
    'rhoa-sev-e-caminhamento.geo.json': exemploRhoa(),
    'misto-estrato-e-rhoa.geo.json': exemploMisto(),
    'aviso-fora-do-brasil.geo.json': exemploAvisoForaDoBrasil(),
    'invalido-de-proposito.geo.json': exemploInvalido(),
  };
}

export const texto = (objeto) => `${JSON.stringify(objeto, null, 2)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [nome, objeto] of Object.entries(gerarExemplos())) {
    writeFileSync(join(RAIZ, 'exemplos', nome), texto(objeto), 'utf8');
    console.log('Gerado:', nome);
  }
}
