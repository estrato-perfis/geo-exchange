// Os exemplos: os válidos passam, o inválido falha com as mensagens esperadas, e todos estão em dia com o gerador.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {validar, validarTexto, validarTextoCompleto, SCHEMA} from '../src/index.js';
import {gerarExemplos, texto} from '../scripts/gerar-exemplos.mjs';

const PASTA = new URL('../exemplos/', import.meta.url);
const arquivos = readdirSync(PASTA).filter((n) => n.endsWith('.geo.json'));
const ler = (nome) => readFileSync(new URL(nome, PASTA), 'utf8');
const validos = arquivos.filter((n) => !n.includes('invalido'));
// Os exemplos da 1.1 começam por "1.1-"; os outros são da 1.0 e não mudam (P7).
const da10 = arquivos.filter((n) => !n.startsWith('1.1-'));
const validos10 = validos.filter((n) => da10.includes(n));

test('1.0: há de 4 a 6 exemplos, com pelo menos um inválido', () => {
  assert.ok(da10.length >= 4 && da10.length <= 6, `há ${da10.length} exemplos da 1.0`);
  assert.ok(da10.some((n) => n.startsWith('invalido')));
});

for (const nome of validos) {
  test(`exemplo válido: ${nome}`, () => {
    const erros = validarTexto(ler(nome));
    assert.deepEqual(erros, [], erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n'));
    // Só o exemplo de aviso traz aviso; os outros saem limpos.
    if (nome.startsWith('aviso')) assert.ok(erros.avisos.length > 0, 'o exemplo de aviso deveria trazer aviso');
    else assert.deepEqual(erros.avisos, []);
  });
}

test('exemplo de aviso: ponto fora do Brasil é válido e traz o aviso (G10)', () => {
  const {erros, avisos} = validarTextoCompleto(ler('aviso-fora-do-brasil.geo.json'));
  assert.deepEqual(erros, []);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].caminho, 'features[0].geometry.coordinates');
  assert.match(avisos[0].mensagem, /fora da área do Brasil/);
});

test('os exemplos estão em dia com o gerador (node scripts/gerar-exemplos.mjs)', () => {
  const gerados = gerarExemplos();
  assert.deepEqual(Object.keys(gerados).sort(), [...arquivos].sort());
  // Sem diferença de fim de linha (o git no Windows pode trocar LF por CRLF na cópia de trabalho).
  for (const [nome, objeto] of Object.entries(gerados)) assert.equal(ler(nome).replaceAll('\r\n', '\n'), texto(objeto), nome);
});

test('os exemplos da 1.0 apontam para o schema 1.0 e cobrem os blocos', () => {
  const docs = validos10.map((n) => JSON.parse(ler(n)));
  for (const d of docs) assert.equal(d.geo_exchange.schema, SCHEMA.$id);
  const blocos = new Set(docs.flatMap((d) => Object.keys(d)));
  for (const b of ['features', 'water_levels', 'potentiometric_surfaces', 'geophysics', 'samples', 'results']) assert.ok(blocos.has(b), b);
  const tipos = new Set(docs.flatMap((d) => d.features.map((f) => f.properties.kind)));
  for (const k of ['borehole', 'monitoring_well', 'sev', 'ert_line']) assert.ok(tipos.has(k), k);
  const geofisica = new Set(docs.flatMap((d) => (d.geophysics ?? []).map((g) => g.kind)));
  assert.deepEqual([...geofisica].sort(), ['ert_2d', 'sev_1d']);
});

test('o exemplo inválido falha com exatamente as mensagens esperadas', () => {
  const erros = validar(JSON.parse(ler('invalido-de-proposito.geo.json')));
  const esperados = [
    ['geo_exchange.version', 'versão não aceita'],
    ['features[0].properties', 'o campo "fotos" não pode ir no arquivo'],
    ['features[0].properties.kind', 'valor "poco" não aceito'],
    ['features[0].properties.links.estrato', 'link não aceito'],
    ['water_levels[0].measured_at', 'com fuso'],
    ['geophysics[0].layers[0].basis', 'deveria ser "interpreted_geophysics"'],
    ['features[1].properties.origin', 'repetido'],
    ['features[0].properties.lithology[2]', 'o topo (3.8 m) deveria ser menor que a base (3.7 m)'],
    ['features[0].properties.lithology[1]', 'se sobrepõe'],
    ['features[1].geometry.coordinates[0]', 'no máximo 180'],
    ['features[1].geometry.coordinates[1]', 'no máximo 90'],
    ['features[1].geometry.coordinates', 'parece UTM'],
    ['features[0].properties.native_xy', 'fica a 50.00 m da geometry'],
    ['water_levels[0].point', 'não está em features'],
    ['geophysics[0].point', 'esperado sev'],
  ];
  for (const [caminho, trecho] of esperados) {
    assert.ok(
      erros.some((e) => e.caminho === caminho && e.mensagem.includes(trecho)),
      `faltou "${trecho}" em ${caminho}. Veio:\n${erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n')}`,
    );
  }
  assert.equal(erros.length, esperados.length, erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n'));
  // O inválido não depende da regra do Brasil, que é só aviso (G10).
  assert.deepEqual(erros.avisos, []);
});
