// O schema em si, a cópia da geotecnia-br e o CLI.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {SCHEMA} from '../src/index.js';
import {ORIGEM, DESTINO, ARQUIVOS, cabecalho} from '../scripts/sincronizar-geotecnia.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

test('schema: draft 2020-12, $id com o marcador da organização e os seis blocos', () => {
  assert.equal(SCHEMA.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(SCHEMA.$id, 'https://estrato-perfis.github.io/geo-exchange/schema/1.0.json');
  for (const b of ['features', 'water_levels', 'potentiometric_surfaces', 'geophysics', 'samples', 'results']) {
    assert.ok(SCHEMA.properties[b], b);
  }
});

test('schema: nenhum objeto fecha os campos (P7), exceto pelos links (P9)', () => {
  const fechados = [];
  const andar = (no, caminho) => {
    if (Array.isArray(no)) return no.forEach((x, k) => andar(x, `${caminho}/${k}`));
    if (!no || typeof no !== 'object') return;
    if ('additionalProperties' in no || 'unevaluatedProperties' in no) fechados.push(caminho);
    for (const [k, v] of Object.entries(no)) andar(v, `${caminho}/${k}`);
  };
  andar(SCHEMA, '#');
  assert.deepEqual(fechados, ['#/$defs/propriedades/properties/links']);
  assert.deepEqual(SCHEMA.$defs.propriedades.properties.links.additionalProperties, {$ref: '#/$defs/linkOficial'});
});

test('a cópia de utm.js e hidraulica.js está igual à geotecnia-br', {skip: !existsSync(ORIGEM) && 'fora do monorepo'}, () => {
  for (const nome of ARQUIVOS) {
    // Sem diferença de fim de linha (o git no Windows pode trocar LF por CRLF na cópia de trabalho).
    const lf = (t) => t.replaceAll('\r\n', '\n');
    const esperado = cabecalho(nome) + lf(readFileSync(join(ORIGEM, nome), 'utf8'));
    assert.equal(lf(readFileSync(join(DESTINO, nome), 'utf8')), esperado, `${nome}: rode node scripts/sincronizar-geotecnia.mjs`);
  }
});

const cli = (...args) => spawnSync(process.execPath, ['bin/validar.mjs', ...args], {cwd: RAIZ, encoding: 'utf8'});

test('CLI: válido sai com 0', () => {
  const r = cli('exemplos/estrato-furos-e-pocos.geo.json', 'exemplos/rhoa-sev-e-caminhamento.geo.json');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK {2}exemplos\/estrato-furos-e-pocos\.geo\.json/);
});

test('CLI: inválido sai com 1 e lista os erros em português', () => {
  const r = cli('exemplos/invalido-de-proposito.geo.json');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /ERRO {2}exemplos\/invalido-de-proposito\.geo\.json \(15 problemas\)/);
  assert.match(r.stdout, /features\[1\]\.geometry\.coordinates: .*parece UTM/);
  assert.doesNotMatch(r.stdout, /aviso/);
});

test('CLI: só avisos (ponto fora do Brasil) sai com 0 e mostra o aviso', () => {
  const r = cli('exemplos/aviso-fora-do-brasil.geo.json');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK {2}exemplos\/aviso-fora-do-brasil\.geo\.json \(1 aviso\)/);
  assert.match(r.stdout, /! aviso: features\[0\]\.geometry\.coordinates: .*fora da área do Brasil/);
});

test('CLI: um arquivo com erro e outro só com aviso sai com 1 e mostra os dois', () => {
  const r = cli('exemplos/aviso-fora-do-brasil.geo.json', 'exemplos/invalido-de-proposito.geo.json');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /! aviso:/);
  assert.match(r.stdout, /ERRO {2}exemplos\/invalido-de-proposito/);
});

test('CLI: sem arquivo sai com 2; arquivo inexistente sai com 1', () => {
  assert.equal(cli().status, 2);
  const r = cli('nao-existe.geo.json');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /não foi possível ler/);
});
