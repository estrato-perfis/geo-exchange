// geo-exchange: validador do arquivo comum (.geo.json) do Estrato Perfis, do Rhoa Geo e do Phreatica.
// validar(objeto) devolve a lista de erros em português: [{caminho, mensagem}]. Lista vazia = arquivo válido.
// Formato e exemplos: https://estratoperfis.com.br

import {readFileSync} from 'node:fs';
import Ajv2020Modulo from 'ajv/dist/2020.js';
import {traduzirErrosAjv} from './mensagens.js';
import {CONFERENCIAS, LIMITES, versaoMenor} from './conferencias.js';

export {LIMITES, TOLERANCIA_XY_M, CAIXA_BRASIL, CONFERENCIAS, versaoMenor, CAMPOS_PROIBIDOS, CAMPOS_DE_JULGAMENTO} from './conferencias.js';
export {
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
} from './conferencias.js';

const Ajv2020 = Ajv2020Modulo.default ?? Ajv2020Modulo;

const lerSchema = (nome) => JSON.parse(readFileSync(new URL(`../schema/${nome}`, import.meta.url), 'utf8'));

/** O JSON Schema da versão 1.0 (objeto). Continua sendo o SCHEMA, para não quebrar quem já o usa. */
export const SCHEMA = lerSchema('1.0.json');

/** O JSON Schema da versão 1.1 (objeto): só campos e blocos opcionais a mais (P7). */
export const SCHEMA_1_1 = lerSchema('1.1.json');

/** Os schemas por versão menor. O validador usa o da versão declarada no arquivo (1.0 ou 1.1; uma 1.2 futura usa o 1.1). */
export const SCHEMAS = {'1.0': SCHEMA, '1.1': SCHEMA_1_1};

const ajv = new Ajv2020({
  allErrors: true,
  verbose: true,
  allowUnionTypes: true,
  // strictSchema recusa palavra-chave desconhecida no schema (erro de digitação); os outros modos estritos são
  // avisos de estilo do Ajv que recusariam construções válidas do draft 2020-12 usadas aqui.
  strictSchema: true, strictNumbers: true, strictTypes: false, strictTuples: false, strictRequired: false,
});
const validarSchema10 = ajv.compile(SCHEMA);
const validarSchema11 = ajv.compile(SCHEMA_1_1);

/**
 * Só o JSON Schema, sem as conferências extras. Usa o schema da versão declarada no arquivo:
 * 1.0.x com o schema 1.0 (arquivos já gravados continuam valendo do mesmo jeito) e 1.1 ou mais com o 1.1.
 */
export function validarSoSchema(objeto) {
  const validarSchema = versaoMenor(objeto) >= 1 ? validarSchema11 : validarSchema10;
  return validarSchema(objeto) ? [] : traduzirErrosAjv(validarSchema.errors);
}

/**
 * Valida um .geo.json já lido (objeto) e separa erros de avisos. Primeiro roda o schema, depois as conferências que
 * o schema não faz (origin único, topo < base, camadas sem sobreposição, coordenadas, native_xy x geometry,
 * referências, malha do caminhamento, P8 e P9).
 * - erros: o arquivo é inválido;
 * - avisos: o arquivo é válido, mas algo merece conferência (por exemplo, coordenada fora do Brasil, decisão G10).
 *   Cada produto decide se recusa o aviso na importação.
 * @returns {{erros: Array<{caminho: string, mensagem: string}>, avisos: Array<{caminho: string, mensagem: string}>}}
 */
export function validarCompleto(objeto) {
  const erros = validarSoSchema(objeto);
  const avisos = [];
  // O P8 em profundidade repete o que o schema já acusou no cabeçalho e nas propriedades: não duplica.
  const vistos = new Set(erros.map((e) => `${e.caminho}|${e.mensagem}`));
  for (const conferir of CONFERENCIAS) {
    for (const {nivel, ...item} of conferir(objeto)) {
      const chave = `${item.caminho}|${item.mensagem}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      (nivel === 'aviso' ? avisos : erros).push(item);
    }
  }
  return {erros, avisos};
}

// A lista de erros continua sendo o retorno de validar() e validarTexto(), para não quebrar quem já a usa.
// Os avisos vão junto, na propriedade avisos da lista (não enumerável: não aparece ao percorrer nem ao comparar).
function listaComAvisos({erros, avisos}) {
  Object.defineProperty(erros, 'avisos', {value: avisos, enumerable: false});
  return erros;
}

/**
 * Como validarCompleto(), mas devolve só a lista de erros, vazia quando o arquivo é válido.
 * Os avisos ficam em validar(objeto).avisos.
 * @returns {Array<{caminho: string, mensagem: string}> & {avisos: Array<{caminho: string, mensagem: string}>}}
 */
export function validar(objeto) {
  return listaComAvisos(validarCompleto(objeto));
}

const mb = (bytes) => (bytes / 1048576).toFixed(1);
const acimaDe5Mb = (bytes) => ({
  caminho: '(arquivo)',
  mensagem: `arquivo com ${mb(bytes)} MB; o limite é ${LIMITES.bytesArquivo / 1048576} MB (até ${LIMITES.bytesArquivoComResultados / 1048576} MB só na 1.1 com resultados de laboratório) (P9)`,
});

/**
 * Valida o texto de um arquivo: tamanho (P9), JSON válido e então validarCompleto(). Devolve {erros, avisos}.
 * O limite é de 5 MB; na 1.1, um arquivo com resultados de laboratório (results) pode ir até 10 MB.
 */
export function validarTextoCompleto(texto) {
  const bytes = Buffer.byteLength(texto, 'utf8');
  if (bytes > LIMITES.bytesArquivoComResultados) {
    return {erros: [{caminho: '(arquivo)', mensagem: `arquivo com ${mb(bytes)} MB; o limite é ${LIMITES.bytesArquivoComResultados / 1048576} MB com resultados e ${LIMITES.bytesArquivo / 1048576} MB sem (P9)`}], avisos: []};
  }
  let objeto;
  try {
    objeto = JSON.parse(texto.replace(/^﻿/, ''));
  } catch (e) {
    if (bytes > LIMITES.bytesArquivo) return {erros: [acimaDe5Mb(bytes)], avisos: []};
    return {erros: [{caminho: '(arquivo)', mensagem: `não é um JSON válido: ${e.message}`}], avisos: []};
  }
  if (bytes > LIMITES.bytesArquivo) {
    const comResultados = versaoMenor(objeto) >= 1 && Array.isArray(objeto?.results) && objeto.results.length > 0;
    if (!comResultados) return {erros: [acimaDe5Mb(bytes)], avisos: []};
  }
  return validarCompleto(objeto);
}

/** Como validarTextoCompleto(), mas devolve a lista de erros, com os avisos em .avisos. */
export function validarTexto(texto) {
  return listaComAvisos(validarTextoCompleto(texto));
}

/** Uma linha por erro (ou aviso), para mostrar ao usuário. */
export function formatarErros(erros) {
  return erros.map((e) => `${e.caminho}: ${e.mensagem}`).join('\n');
}
