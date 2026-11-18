#!/usr/bin/env node
// Valida um ou mais arquivos .geo.json.
//
//   node bin/validar.mjs arquivo.geo.json [outro.geo.json ...]
//
// Sai com código 0 se todos forem válidos (mesmo com avisos), 1 se algum tiver erro e 2 se faltar o arquivo.
import {readFileSync, statSync} from 'node:fs';
import {validarTextoCompleto, LIMITES} from '../src/index.js';

const arquivos = process.argv.slice(2);
if (arquivos.length === 0 || arquivos.includes('--help') || arquivos.includes('-h')) {
  console.log('Uso: node bin/validar.mjs arquivo.geo.json [outro.geo.json ...]');
  process.exit(arquivos.length === 0 ? 2 : 0);
}

const contar = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

let falhou = false;
for (const caminho of arquivos) {
  let resultado;
  try {
    // O tamanho é conferido antes de ler, para não carregar um arquivo enorme (P9).
    const {size} = statSync(caminho);
    resultado = size > LIMITES.bytesArquivoComResultados
      ? {erros: [{caminho: '(arquivo)', mensagem: `arquivo com ${(size / 1048576).toFixed(1)} MB; o limite é ${LIMITES.bytesArquivoComResultados / 1048576} MB com resultados de laboratório e ${LIMITES.bytesArquivo / 1048576} MB sem (P9)`}], avisos: []}
      : validarTextoCompleto(readFileSync(caminho, 'utf8'));
  } catch (e) {
    resultado = {erros: [{caminho: '(arquivo)', mensagem: `não foi possível ler: ${e.message}`}], avisos: []};
  }
  const {erros, avisos} = resultado;
  const sufixo = avisos.length > 0 ? ` (${contar(avisos.length, 'aviso', 'avisos')})` : '';
  if (erros.length === 0) {
    console.log(`OK  ${caminho}${sufixo}`);
  } else {
    falhou = true;
    console.log(`ERRO  ${caminho} (${contar(erros.length, 'problema', 'problemas')})${sufixo}`);
    for (const e of erros) console.log(`  - ${e.caminho}: ${e.mensagem}`);
  }
  for (const a of avisos) console.log(`  ! aviso: ${a.caminho}: ${a.mensagem}`);
}
process.exit(falhou ? 1 : 0);
