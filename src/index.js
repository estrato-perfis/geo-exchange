// geo-exchange: validador do arquivo comum (.geo.json) do Estrato Perfis, do Rhoa Geo e do Phreatica.
// validar(objeto) devolve a lista de erros em português: [{caminho, mensagem}]. Lista vazia = arquivo válido.
// Formato e exemplos: https://estratoperfis.com.br

import {readFileSync} from 'node:fs';
import Ajv2020Modulo from 'ajv/dist/2020.js';
import {traduzirErrosAjv} from './mensagens.js';
import {CONFERENCIAS, LIMITES} from './conferencias.js';

export {LIMITES, TOLERANCIA_XY_M, CAIXA_BRASIL, CONFERENCIAS} from './conferencias.js';
export {
  conferirOrigensUnicas,
  conferirProfundidades,
  conferirCoordenadas,
  conferirNativoXy,
  conferirReferencias,
  conferirMalhaErt,
  conferirConteudo,
} from './conferencias.js';

const Ajv2020 = Ajv2020Modulo.default ?? Ajv2020Modulo;

/** O JSON Schema da versão 1.0 (objeto). */
export const SCHEMA = JSON.parse(readFileSync(new URL('../schema/1.0.json', import.meta.url), 'utf8'));

const ajv = new Ajv2020({
  allErrors: true,
  verbose: true,
  allowUnionTypes: true,
  // strictSchema recusa palavra-chave desconhecida no schema (erro de digitação); os outros modos estritos são
  // avisos de estilo do Ajv que recusariam construções válidas do draft 2020-12 usadas aqui.
  strictSchema: true, strictNumbers: true, strictTypes: false, strictTuples: false, strictRequired: false,
});
const validarSchema = ajv.compile(SCHEMA);

/** Só o JSON Schema, sem as conferências extras. */
export function validarSoSchema(objeto) {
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
  for (const conferir of CONFERENCIAS) {
    for (const {nivel, ...item} of conferir(objeto)) (nivel === 'aviso' ? avisos : erros).push(item);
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

/** Valida o texto de um arquivo: tamanho (P9: 5 MB), JSON válido e então validarCompleto(). Devolve {erros, avisos}. */
export function validarTextoCompleto(texto) {
  const bytes = Buffer.byteLength(texto, 'utf8');
  if (bytes > LIMITES.bytesArquivo) {
    return {erros: [{caminho: '(arquivo)', mensagem: `arquivo com ${(bytes / 1048576).toFixed(1)} MB; o limite é ${LIMITES.bytesArquivo / 1048576} MB (P9)`}], avisos: []};
  }
  let objeto;
  try {
    objeto = JSON.parse(texto.replace(/^﻿/, ''));
  } catch (e) {
    return {erros: [{caminho: '(arquivo)', mensagem: `não é um JSON válido: ${e.message}`}], avisos: []};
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
