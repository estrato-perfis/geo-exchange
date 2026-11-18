// Versão 1.1: o schema novo, os exemplos novos e as regras que valem como erro na 1.1 e como aviso na 1.0 (P7).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validar, validarTexto, validarTextoCompleto, SCHEMA, SCHEMA_1_1, SCHEMAS, LIMITES, versaoMenor} from '../src/index.js';

const PASTA = new URL('../exemplos/', import.meta.url);
const ler = (nome) => readFileSync(new URL(nome, PASTA), 'utf8');
const da11 = readdirSync(PASTA).filter((n) => n.startsWith('1.1-') && n.endsWith('.geo.json'));
const validos11 = da11.filter((n) => !n.includes('invalido'));
const linhas = (lista) => lista.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n');
const tem = (lista, caminho, trecho) =>
  assert.ok(lista.some((e) => e.caminho === caminho && e.mensagem.includes(trecho)), `faltou "${trecho}" em ${caminho}. Veio:\n${linhas(lista)}`);

const exemplo = (nome) => JSON.parse(ler(nome));
/** O mesmo arquivo declarado como 1.0 (para conferir que a regra nova vira só aviso). */
const comoVersao10 = (doc) => {
  const d = structuredClone(doc);
  d.geo_exchange.version = '1.0.0';
  d.geo_exchange.schema = SCHEMA.$id;
  return d;
};

// ---------------------------------------------------------------- Schema

test('schema 1.1: $id, versão menor e os blocos novos', () => {
  assert.equal(SCHEMA_1_1.$id, 'https://estrato-perfis.github.io/geo-exchange/schema/1.1.json');
  assert.equal(SCHEMAS['1.0'], SCHEMA);
  assert.equal(SCHEMAS['1.1'], SCHEMA_1_1);
  for (const b of ['features', 'water_levels', 'potentiometric_surfaces', 'geophysics', 'samples', 'results', 'hydraulic_tests', 'obligations', 'terrain_profiles']) {
    assert.ok(SCHEMA_1_1.properties[b], b);
  }
  assert.equal(SCHEMA_1_1.$defs.textoLongo.maxLength, 6000);
});

test('schema 1.1: tudo o que era do 1.0 continua lá (só acréscimo)', () => {
  for (const k of Object.keys(SCHEMA.$defs)) assert.ok(SCHEMA_1_1.$defs[k], `$defs.${k}`);
  for (const k of Object.keys(SCHEMA.properties)) assert.ok(SCHEMA_1_1.properties[k], `properties.${k}`);
  assert.deepEqual(SCHEMA_1_1.required, SCHEMA.required);
});

test('schema 1.1: nenhum objeto fecha os campos (P7), exceto pelos links (P9)', () => {
  const fechados = [];
  const andar = (no, caminho) => {
    if (Array.isArray(no)) return no.forEach((x, k) => andar(x, `${caminho}/${k}`));
    if (!no || typeof no !== 'object') return;
    if ('additionalProperties' in no || 'unevaluatedProperties' in no) fechados.push(caminho);
    for (const [k, v] of Object.entries(no)) andar(v, `${caminho}/${k}`);
  };
  andar(SCHEMA_1_1, '#');
  assert.deepEqual(fechados, ['#/$defs/propriedades/properties/links']);
});

test('versaoMenor lê a versão declarada', () => {
  assert.equal(versaoMenor({geo_exchange: {version: '1.0.0'}}), 0);
  assert.equal(versaoMenor({geo_exchange: {version: '1.1.0'}}), 1);
  assert.equal(versaoMenor({geo_exchange: {version: '1.12.3'}}), 12);
  assert.equal(versaoMenor({}), 0);
  assert.equal(versaoMenor(null), 0);
});

// ---------------------------------------------------------------- Exemplos

test('1.1: há exemplos válidos e um inválido, todos apontando para o schema 1.1', () => {
  assert.ok(validos11.length >= 4, `há ${validos11.length} exemplos válidos da 1.1`);
  assert.ok(da11.some((n) => n.includes('invalido')));
  for (const n of da11) {
    const d = exemplo(n);
    assert.equal(d.geo_exchange.version, '1.1.0', n);
    assert.equal(d.geo_exchange.schema, SCHEMA_1_1.$id, n);
  }
});

for (const nome of validos11) {
  test(`exemplo 1.1 válido e sem aviso: ${nome}`, () => {
    const erros = validarTexto(ler(nome));
    assert.deepEqual(erros, [], linhas(erros));
    assert.deepEqual(erros.avisos, [], linhas(erros.avisos));
  });
}

test('os exemplos da 1.1 cobrem os blocos e os campos novos', () => {
  const docs = validos11.map(exemplo);
  const blocos = new Set(docs.flatMap((d) => Object.keys(d)));
  for (const b of ['samples', 'results', 'hydraulic_tests', 'obligations', 'terrain_profiles', 'geophysics', 'water_levels']) assert.ok(blocos.has(b), b);
  const todas = docs.flatMap((d) => d.features.map((f) => f.properties));
  assert.ok(todas.some((p) => p.planned === true), 'ponto planejado');
  assert.ok(todas.some((p) => typeof p.aquifer_unit === 'string'), 'aquifer_unit');
  assert.ok(todas.some((p) => p.kind === 'sample_point'), 'sample_point');
  const ert = docs.flatMap((d) => (d.geophysics ?? []).filter((g) => g.kind === 'ert_2d'));
  assert.ok(ert.filter((g) => g.measured_at).length >= 2, 'a mesma linha em duas datas');
  assert.ok(ert.some((g) => Array.isArray(g.model.chargeability)), 'chargeability');
  const resultados = docs.flatMap((d) => d.results ?? []);
  assert.ok(resultados.some((r) => r.source === 'field') && resultados.some((r) => r.qualifier === '<'));
  assert.ok(docs.flatMap((d) => d.water_levels ?? []).some((l) => l.reading_kind === 'sampling'));
});

test('um leitor 1.0 aceita os exemplos da 1.1 (os blocos novos são ignorados, P7)', () => {
  for (const nome of validos11) {
    const doc = comoVersao10(exemplo(nome));
    const erros = validar(doc);
    assert.deepEqual(erros, [], `${nome}\n${linhas(erros)}`);
  }
});

test('o exemplo inválido da 1.1 falha com exatamente as mensagens esperadas', () => {
  const erros = validar(exemplo('1.1-invalido-de-proposito.geo.json'));
  const esperados = [
    ['features[0].properties.construction', 'o campo "foto" não pode ir no arquivo'],
    ['samples[0].sample_type', 'valor "duplicata" não aceito'],
    ['water_levels[1]', 'são a mesma hora em fusos diferentes'],
    ['results[8]', 'repetido'],
    ['samples[3].point', 'é do tipo "sev"'],
    ['results[0]', 'o campo "exceeds" não pode ir no arquivo'],
    ['results[1].sample', 'que não está em samples'],
    ['results[2].value', 'com qualifier "=" o valor deveria ser um número'],
    ['hydraulic_tests[0]', 'pelo menos um resultado'],
    ['terrain_profiles[0].points[2]', 'deveria ser maior que a do ponto anterior'],
  ];
  for (const [caminho, trecho] of esperados) tem(erros, caminho, trecho);
  assert.equal(erros.length, esperados.length, linhas(erros));
  assert.deepEqual(erros.avisos, []);
});

// ---------------------------------------------------------------- Regras endurecidas: erro na 1.1, aviso na 1.0

const base11 = () => exemplo('1.1-phreatica-amostras-e-resultados.geo.json');

test('P8 em profundidade: erro na 1.1, aviso na 1.0', () => {
  const doc = base11();
  doc.features[0].properties.lithology[0].fotos = ['camada.jpg'];
  tem(validar(doc), 'features[0].properties.lithology[0]', 'o campo "fotos" não pode ir no arquivo');
  const antigo = validar(comoVersao10(doc));
  assert.deepEqual(antigo, [], linhas(antigo));
  tem(antigo.avisos, 'features[0].properties.lithology[0]', 'o campo "fotos" não pode ir no arquivo');
});

test('P8 em profundidade não duplica o que o schema já acusou', () => {
  const doc = base11();
  doc.features[0].properties.logo = 'x';
  const erros = validar(doc);
  assert.equal(erros.filter((e) => e.mensagem.includes('"logo"')).length, 1, linhas(erros));
});

test('P11: leitura de N.A. numa SEV é erro na 1.1 e aviso na 1.0', () => {
  const doc = exemplo('rhoa-sev-e-caminhamento.geo.json');
  doc.water_levels = [{point: doc.features[0].properties.origin, campaign: {origin: {app: 'rhoa-geo', id: 'c1'}}, measured_at: '2026-10-02T10:00:00-03:00', status: 'measured'}];
  const antigo = validar(doc);
  assert.deepEqual(antigo, [], linhas(antigo));
  tem(antigo.avisos, 'water_levels[0].point', 'é do tipo "sev"');
  doc.geo_exchange.version = '1.1.0';
  doc.geo_exchange.schema = SCHEMA_1_1.$id;
  tem(validar(doc), 'water_levels[0].point', 'é do tipo "sev"');
});

test('measured_at pelo instante: erro na 1.1, aviso na 1.0; o mesmo texto continua erro nas duas', () => {
  const doc = base11();
  doc.water_levels.push({...structuredClone(doc.water_levels[0]), measured_at: '2026-11-10T12:05:00Z'});
  tem(validar(doc), 'water_levels[1]', 'mesma hora em fusos diferentes');
  const antigo = validar(comoVersao10(doc));
  assert.deepEqual(antigo, [], linhas(antigo));
  tem(antigo.avisos, 'water_levels[1]', 'mesma hora em fusos diferentes');
  const igual = comoVersao10(base11());
  igual.water_levels.push(structuredClone(igual.water_levels[0]));
  tem(validar(igual), 'water_levels[1]', 'repetido');
});

test('EPSG: 31977 conferido na 1.1 (erro) e só aviso na 1.0; EPSG desconhecido é aviso só na 1.1', () => {
  const doc = base11();
  doc.features[1].properties.native_xy.epsg = 31977;
  tem(validar(doc), 'features[1].properties.native_xy', 'EPSG 31977');
  const antigo = validar(comoVersao10(doc));
  assert.deepEqual(antigo, [], linhas(antigo));
  tem(antigo.avisos, 'features[1].properties.native_xy', 'EPSG 31977');

  const outro = base11();
  outro.features[1].properties.native_xy.epsg = 5880;
  const r = validar(outro);
  assert.deepEqual(r, [], linhas(r));
  tem(r.avisos, 'features[1].properties.native_xy', 'EPSG 5880 não conferido');
  assert.deepEqual(validar(comoVersao10(outro)).avisos, []);
});

test('endereço do schema com o marcador ORGANIZACAO: aviso em qualquer versão', () => {
  const doc = comoVersao10(base11());
  doc.geo_exchange.schema = 'https://ORGANIZACAO.github.io/geo-exchange/schema/1.0.json';
  const r = validar(doc);
  assert.deepEqual(r, [], linhas(r));
  tem(r.avisos, 'geo_exchange.schema', 'ORGANIZACAO');
});

// ---------------------------------------------------------------- Blocos novos

test('P10: nenhum campo de julgamento em amostras, resultados e ensaios', () => {
  const doc = exemplo('1.1-estrato-ensaios-hidraulicos.geo.json');
  doc.hydraulic_tests[0].Conforme = true;
  tem(validar(doc), 'hydraulic_tests[0]', 'o campo "Conforme" não pode ir no arquivo');
});

test('amostra: trecho de profundidade e amostra original no arquivo', () => {
  const doc = base11();
  doc.samples[0].depth = {top_m: 2.0, bottom_m: 1.0};
  doc.samples[1].parent_sample = {app: 'phreatica', id: 'nao-existe'};
  const erros = validar(doc);
  tem(erros, 'samples[0].depth', 'o topo (2 m) deveria ser menor que a base (1 m)');
  tem(erros, 'samples[1].parent_sample', 'não está em samples');
});

test('resultado: CAS no formato certo; LD maior que o LQ é aviso', () => {
  const doc = base11();
  doc.results[0].parameter.cas = '71432';
  doc.results[1].ld = 2.0;
  const r = validar(doc);
  tem(r, 'results[0].parameter.cas', 'número CAS inválido');
  tem(r.avisos, 'results[1]', 'o LD (2) é maior que o LQ (1)');
});

test('ensaio: aponta para poço ou furo (P11)', () => {
  const doc = exemplo('1.1-estrato-ensaios-hidraulicos.geo.json');
  doc.features.push(structuredClone(exemplo('rhoa-sev-e-caminhamento.geo.json').features[0]));
  doc.hydraulic_tests[0].point = doc.features[2].properties.origin;
  tem(validar(doc), 'hydraulic_tests[0].point', 'é do tipo "sev"');
});

test('prazo: pontos no arquivo e recorrência válida', () => {
  const doc = exemplo('1.1-phreatica-agenda-e-pontos-planejados.geo.json');
  doc.obligations[0].points.push({app: 'phreatica', id: 'sumiu'});
  doc.obligations[1].recurrence = {every: 0, unit: 'week'};
  const erros = validar(doc);
  tem(erros, 'obligations[0].points[3]', 'não está em features');
  tem(erros, 'obligations[1].recurrence.every', 'no mínimo 1');
  tem(erros, 'obligations[1].recurrence.unit', 'valor "week" não aceito');
});

test('caminhamento no tempo: a mesma linha na mesma data repetida é erro; chargeability na malha de rho', () => {
  const doc = exemplo('1.1-rhoa-caminhamento-no-tempo.geo.json');
  doc.geophysics[1].measured_at = doc.geophysics[0].measured_at;
  doc.geophysics[1].model.chargeability.pop();
  const erros = validar(doc);
  tem(erros, 'geophysics[1]', 'repetido');
  tem(erros, 'geophysics[1].model.chargeability', 'a mesma malha de rho');
});

test('perfil do terreno: linha do tipo certo', () => {
  const doc = exemplo('1.1-rhoa-caminhamento-no-tempo.geo.json');
  doc.terrain_profiles[0].line = {app: 'rhoa-geo', id: 'nao-existe'};
  tem(validar(doc), 'terrain_profiles[0].line', 'não está em features');
});

test('textoLongo de até 6.000 caracteres na 1.1 (era 2.000)', () => {
  const doc = base11();
  doc.features[0].properties.lithology[0].description = 'a'.repeat(5000);
  assert.deepEqual(validar(doc), []);
  tem(validar(comoVersao10(doc)), 'features[0].properties.lithology[0].description', 'no máximo 2000');
});

// ---------------------------------------------------------------- P9: 10 MB com resultados

function arquivoGrande(versao, comResultados) {
  const doc = base11();
  if (versao === '1.0') Object.assign(doc, comoVersao10(doc));
  if (!comResultados) doc.results = [];
  const alvo = LIMITES.bytesArquivo + 200000;
  doc.features[0].properties.campo_futuro = [];
  const pedaco = 'x'.repeat(9000);
  while (Buffer.byteLength(JSON.stringify(doc)) < alvo) doc.features[0].properties.campo_futuro.push(pedaco);
  return JSON.stringify(doc);
}

test('P9: entre 5 e 10 MB, só na 1.1 e só com resultados', () => {
  const ok = validarTextoCompleto(arquivoGrande('1.1', true));
  assert.deepEqual(ok.erros, [], linhas(ok.erros));
  tem(validarTexto(arquivoGrande('1.1', false)), '(arquivo)', 'o limite é 5 MB');
  tem(validarTexto(arquivoGrande('1.0', true)), '(arquivo)', 'o limite é 5 MB');
  tem(validarTexto(' '.repeat(LIMITES.bytesArquivoComResultados + 1)), '(arquivo)', 'o limite é 10 MB');
});

test('CLI: os exemplos da 1.1 saem com 0 e o inválido com 1', () => {
  const RAIZ = fileURLToPath(new URL('..', import.meta.url));
  const cli = (...args) => spawnSync(process.execPath, ['bin/validar.mjs', ...args], {cwd: RAIZ, encoding: 'utf8'});
  const bons = cli(...validos11.map((n) => `exemplos/${n}`));
  assert.equal(bons.status, 0, bons.stdout + bons.stderr);
  const ruim = cli('exemplos/1.1-invalido-de-proposito.geo.json');
  assert.equal(ruim.status, 1);
  assert.match(ruim.stdout, /\(10 problemas\)/);
});
