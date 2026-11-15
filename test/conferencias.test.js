// Um teste para cada conferência e para os limites que o schema expressa (P7, P8, P9).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validar, validarCompleto, validarTexto, validarSoSchema, LIMITES} from '../src/index.js';
import {latlonParaUtm} from '../src/vendor/utm.js';

const exemplo = (nome) => JSON.parse(readFileSync(new URL(`../exemplos/${nome}`, import.meta.url), 'utf8'));
const furos = () => exemplo('estrato-furos-e-pocos.geo.json');
const rede = () => exemplo('estrato-rede-e-campanha.geo.json');
const rhoa = () => exemplo('rhoa-sev-e-caminhamento.geo.json');

const tem = (erros, caminho, trecho) =>
  assert.ok(
    erros.some((e) => e.caminho === caminho && e.mensagem.includes(trecho)),
    `faltou "${trecho}" em ${caminho}. Veio:\n${erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n') || '(nenhum erro)'}`,
  );
const semErros = (erros) => assert.deepEqual(erros, [], erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n'));

// ---------------------------------------------------------------- 1. origin único

test('origin repetido em features', () => {
  const d = furos();
  d.features[1].properties.origin = {...d.features[0].properties.origin};
  tem(validar(d), 'features[1].properties.origin', 'repetido');
});

test('o mesmo id em produtos diferentes não é repetição (o par é app + id)', () => {
  const d = furos();
  d.features[1].properties.origin = {app: 'rhoa-geo', id: d.features[0].properties.origin.id};
  semErros(validar(d).filter((e) => e.mensagem.includes('repetido')));
});

test('leitura de N.A. repetida (poço + campanha + data e hora)', () => {
  const d = rede();
  d.water_levels.push(structuredClone(d.water_levels[0]));
  tem(validar(d), 'water_levels[4]', 'repetido');
});

test('mapa potenciométrico repetido para a mesma campanha', () => {
  const d = rede();
  d.potentiometric_surfaces.push(structuredClone(d.potentiometric_surfaces[0]));
  tem(validar(d), 'potentiometric_surfaces[1].campaign', 'repetido');
});

test('duas interpretações da mesma SEV no mesmo arquivo', () => {
  const d = rhoa();
  d.geophysics.push(structuredClone(d.geophysics[0]));
  tem(validar(d), 'geophysics[2]', 'repetido');
});

// ---------------------------------------------------------------- 2. topo < base

test('litologia com topo igual à base', () => {
  const d = furos();
  d.features[0].properties.lithology[0].bottom_m = 0.0;
  tem(validar(d), 'features[0].properties.lithology[0]', 'deveria ser menor que a base');
});

test('filtro (screen) com topo abaixo da base', () => {
  const d = furos();
  d.features[0].properties.construction.screen = {top_m: 3.0, bottom_m: 2.0};
  tem(validar(d), 'features[0].properties.construction.screen', 'deveria ser menor que a base');
});

test('camada da SEV com topo abaixo da base', () => {
  const d = rhoa();
  d.geophysics[0].layers[0].bottom_m = 0.0;
  tem(validar(d), 'geophysics[0].layers[0]', 'deveria ser menor que a base');
});

test('camada ou trecho abaixo da profundidade final', () => {
  const d = furos();
  d.features[0].properties.lithology.at(-1).bottom_m = 4.5;
  d.features[0].properties.construction.screen.bottom_m = 4.5;
  const erros = validar(d);
  tem(erros, 'features[0].properties.lithology[2]', 'passa da profundidade final');
  tem(erros, 'features[0].properties.construction.screen', 'passa da profundidade final');
});

// ---------------------------------------------------------------- 3. camadas sem sobreposição

test('litologia com camadas sobrepostas', () => {
  const d = furos();
  d.features[1].properties.lithology[2].top_m = 4.0; // a anterior vai até 4,5 m
  tem(validar(d), 'features[1].properties.lithology[2]', 'se sobrepõe');
});

test('litologia com lacuna entre camadas é aceita (trecho sem recuperação)', () => {
  const d = furos();
  d.features[1].properties.lithology[2].top_m = 5.0;
  semErros(validar(d));
});

test('camadas da SEV sobrepostas e semiespaço fora do fim', () => {
  const d = rhoa();
  d.geophysics[0].layers[1].top_m = 1.0;
  const erros = validar(d);
  tem(erros, 'geophysics[0].layers[1]', 'se sobrepõe');
  const e = rhoa();
  e.geophysics[0].layers = [e.geophysics[0].layers[2], e.geophysics[0].layers[0]];
  tem(validar(e), 'geophysics[0].layers[0]', 'só a última camada');
});

// ---------------------------------------------------------------- 4. longitude e latitude: impossível é erro; fora do Brasil é aviso (G10)

test('UTM no lugar de longitude e latitude é erro', () => {
  const d = furos();
  d.features[0].geometry.coordinates = [741820.0, 6944710.0];
  tem(validar(d), 'features[0].geometry.coordinates', 'parece UTM');
});

test('latitude 95 é coordenada impossível: erro, no schema e na conferência', () => {
  const d = rhoa();
  d.features[0].geometry.coordinates = [-48.55, 95];
  const {erros, avisos} = validarCompleto(d);
  tem(erros, 'features[0].geometry.coordinates[1]', 'no máximo 90');
  tem(erros, 'features[0].geometry.coordinates', 'impossível');
  assert.deepEqual(avisos, []);
});

test('coordenada fora do Brasil é aviso: o arquivo continua válido', () => {
  const d = rhoa();
  d.features[0].geometry.coordinates = [-9.14, 38.72];
  const {erros, avisos} = validarCompleto(d);
  semErros(erros);
  tem(avisos, 'features[0].geometry.coordinates', 'fora da área do Brasil');
});

test('ponto fictício no Uruguai fica dentro da caixa larga do Brasil: nem erro nem aviso', () => {
  const d = rhoa();
  d.features[0].geometry.coordinates = [-56.1, -34.85];
  const {erros, avisos} = validarCompleto(d);
  semErros(erros);
  assert.deepEqual(avisos, []);
});

test('longitude e latitude trocadas: aviso; o native_xy que não bate continua erro', () => {
  const d = rhoa();
  const [lon, lat] = d.features[0].geometry.coordinates;
  d.features[0].geometry.coordinates = [lat, lon];
  const {erros, avisos} = validarCompleto(d);
  semErros(erros); // a SEV do Rhoa não tem native_xy
  tem(avisos, 'features[0].geometry.coordinates', 'parecem trocadas');
  const f = furos();
  const [lon2, lat2] = f.features[0].geometry.coordinates;
  f.features[0].geometry.coordinates = [lat2, lon2];
  const r = validarCompleto(f);
  tem(r.avisos, 'features[0].geometry.coordinates', 'parecem trocadas');
  tem(r.erros, 'features[0].properties.native_xy', 'da geometry');
});

test('vértice da linha e isolinha: impossível é erro, fora do Brasil é aviso', () => {
  const d = rede();
  d.potentiometric_surfaces[0].contours.features[0].geometry.coordinates[1] = [0, 0];
  const r1 = validarCompleto(d);
  semErros(r1.erros);
  tem(r1.avisos, 'potentiometric_surfaces[0].contours.features[0].geometry.coordinates[1]', 'fora da área do Brasil');
  const r = rhoa();
  r.features[1].geometry.coordinates[1] = [-200, -27.6];
  tem(validar(r), 'features[1].geometry.coordinates[1]', 'impossível');
});

test('a lista de validar() segue só com erros; os avisos vão em .avisos, sem aparecer ao comparar', () => {
  const d = rhoa();
  d.features[0].geometry.coordinates = [-9.14, 38.72];
  const erros = validar(d);
  assert.deepEqual(erros, []); // quem compara a lista com [] não quebra
  assert.equal(erros.avisos.length, 1);
  assert.deepEqual(Object.keys(erros), []);
  assert.equal(JSON.stringify(erros), '[]');
  assert.equal(validarTexto(JSON.stringify(d)).avisos.length, 1);
  assert.deepEqual(validarTexto('não é json').avisos, []);
});

// ---------------------------------------------------------------- 5. native_xy bate com a geometry

test('native_xy dentro da tolerância passa; 5 m fora falha', () => {
  const d = furos();
  d.features[0].properties.native_xy.x += 0.5;
  semErros(validar(d));
  d.features[0].properties.native_xy.x += 4.5;
  tem(validar(d), 'features[0].properties.native_xy', 'fica a 5.00 m da geometry');
});

test('native_xy com o EPSG do fuso errado (23S em vez de 22S)', () => {
  const d = furos();
  d.features[0].properties.native_xy.epsg = 31983;
  tem(validar(d), 'features[0].properties.native_xy', 'Confira o fuso');
});

test('native_xy geográfico (EPSG 4674) é conferido; EPSG sem conversão aqui é aceito sem conferir', () => {
  const d = furos();
  const [lon, lat] = d.features[0].geometry.coordinates;
  d.features[0].properties.native_xy = {x: lon, y: lat, epsg: 4674};
  semErros(validar(d));
  d.features[0].properties.native_xy = {x: lon + 0.001, y: lat, epsg: 4674};
  tem(validar(d), 'features[0].properties.native_xy', 'da geometry');
  d.features[0].properties.native_xy = {x: 741820, y: 6944760, epsg: 29192}; // SAD69 / UTM 22S: fora do alcance desta conferência
  semErros(validar(d));
});

test('na linha de caminhamento, native_xy é o início dela', () => {
  const d = rhoa();
  const [lon, lat] = d.features[1].geometry.coordinates[0];
  const utm = latlonParaUtm(lat, lon, 22, 'S');
  d.features[1].properties.native_xy = {x: utm.e, y: utm.n, epsg: 31982};
  semErros(validar(d));
  d.features[1].properties.native_xy.x += 235; // o fim da linha, não o início
  tem(validar(d), 'features[1].properties.native_xy', 'da geometry');
});

// ---------------------------------------------------------------- Referências e malha do caminhamento

test('leitura, mapa e geofísica apontam para pontos que existem e do tipo certo', () => {
  const d = rede();
  d.features = d.features.filter((f) => f.properties.code !== 'PM-04');
  const erros = validar(d);
  tem(erros, 'water_levels[3].point', 'não está em features');
  tem(erros, 'potentiometric_surfaces[0].wells_excluded[0]', 'não está em features');
  const r = rhoa();
  r.geophysics[1].line = r.geophysics[0].point;
  tem(validar(r), 'geophysics[1].line', 'esperado ert_line');
});

test('malha do ert_2d: número de linhas, de células, bordas crescentes e cotas', () => {
  const d = rhoa();
  const m = d.geophysics[1].model;
  m.rho.pop();
  m.rho[0].pop();
  m.x_edges[2] = m.x_edges[1];
  m.surface_elevation.pop();
  const erros = validar(d);
  tem(erros, 'geophysics[1].model.rho', 'esperado 5');
  tem(erros, 'geophysics[1].model.rho[0]', 'esperado 6');
  tem(erros, 'geophysics[1].model.x_edges', 'crescente');
  tem(erros, 'geophysics[1].model.surface_elevation', 'esperado 7');
});

test('linha de caminhamento precisa ser LineString, e o furo, Point', () => {
  const d = rhoa();
  d.features[1].geometry = {type: 'Point', coordinates: d.features[1].geometry.coordinates[0]};
  tem(validar(d), 'features[1].geometry.type', 'deveria ser "LineString"');
  const f = furos();
  f.features[0].geometry = {type: 'LineString', coordinates: [f.features[0].geometry.coordinates, f.features[1].geometry.coordinates]};
  tem(validar(f), 'features[0].geometry.type', 'deveria ser "Point"');
});

// ---------------------------------------------------------------- P7: campos desconhecidos e série 1.x

test('P7: campos desconhecidos são aceitos em todo nível, e qualquer 1.x também', () => {
  const d = rede();
  d.campo_novo_raiz = {a: 1};
  d.geo_exchange.campo_novo = 'x';
  d.features[0].properties.campo_novo = [1, 2, 3];
  d.water_levels[0].campo_novo = true;
  d.geo_exchange.version = '1.7.3';
  semErros(validar(d));
  d.geo_exchange.version = '2.0.0';
  tem(validar(d), 'geo_exchange.version', 'versão não aceita');
});

test('samples e results ficam reservados: listas de conteúdo livre na v1', () => {
  const d = furos();
  d.samples = [{qualquer: 'coisa'}];
  d.results = [];
  semErros(validar(d));
  d.samples = {nao: 'é lista'};
  tem(validar(d), 'samples', 'deveria ser lista');
});

// ---------------------------------------------------------------- P8 e P9

test('P8: campos de dado pessoal recusados no cabeçalho e nas propriedades', () => {
  const d = furos();
  d.geo_exchange.source.logo = 'logo.png';
  d.features[1].properties.technician = 'Fulano';
  d.features[1].properties.crea = '000000';
  const erros = validar(d);
  tem(erros, 'geo_exchange.source', 'o campo "logo"');
  tem(erros, 'features[1].properties', 'o campo "technician"');
  tem(erros, 'features[1].properties', 'o campo "crea"');
});

test('P8: arquivo embutido (data:) é recusado mesmo em campo desconhecido', () => {
  const d = furos();
  d.features[0].properties.campo_novo = {anexo: 'data:image/png;base64,iVBORw0KGgo='};
  tem(validar(d), 'features[0].properties.campo_novo.anexo', 'arquivo embutido');
});

test('P9: links só para os três domínios oficiais, em https', () => {
  const d = furos();
  d.features[0].properties.links = {estrato: 'https://app.estratoperfis.com.br/furos/1', rhoa: 'https://rhoageo.com', phreatica: 'https://phreatica.com/x'};
  semErros(validar(d));
  d.features[0].properties.links = {estrato: 'http://estratoperfis.com.br'};
  tem(validar(d), 'features[0].properties.links.estrato', 'link não aceito');
  d.features[0].properties.links = {outro: 'https://estratoperfis.com.br.exemplo.com'};
  tem(validar(d), 'features[0].properties.links.outro', 'link não aceito');
});

test('P9: limites de quantidade e de texto', () => {
  const d = furos();
  d.features = Array.from({length: 501}, (_, k) => {
    const f = structuredClone(d.features[0]);
    f.properties.origin.id = `id-${k}`;
    return f;
  });
  tem(validarSoSchema(d), 'features', 'no máximo 500 itens');
  const t = furos();
  t.features[0].properties.lithology[0].description = 'x'.repeat(2001);
  t.features[0].properties.campo_novo = 'y'.repeat(LIMITES.caracteresTexto + 1);
  const erros = validar(t);
  tem(erros, 'features[0].properties.lithology[0].description', 'no máximo 2000 caracteres');
  tem(erros, 'features[0].properties.campo_novo', 'o limite é 10000');
});

test('P9: arquivo acima de 5 MB e texto que não é JSON', () => {
  tem(validarTexto(' '.repeat(LIMITES.bytesArquivo + 1)), '(arquivo)', 'o limite é 5 MB');
  tem(validarTexto('{"type": "FeatureCollection",'), '(arquivo)', 'não é um JSON válido');
  semErros(validarTexto(`﻿${JSON.stringify(furos())}`)); // BOM no início é tolerado
});

test('a conferência não quebra com arquivo malformado', () => {
  for (const lixo of [null, 42, 'texto', [], {features: 'x'}, {features: [null, {properties: 5}]}, {geophysics: [{kind: 'ert_2d', model: {x_edges: 'a'}}]}]) {
    assert.ok(Array.isArray(validar(lixo)));
    assert.ok(validar(lixo).length > 0);
  }
});
