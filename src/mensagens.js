// Tradução dos erros do Ajv para mensagens em português, com o caminho no arquivo.

const TIPOS = {
  object: 'objeto',
  array: 'lista',
  string: 'texto',
  number: 'número',
  integer: 'número inteiro',
  boolean: 'verdadeiro ou falso',
  null: 'nulo',
};

const COMPARACAO = {'>=': 'no mínimo', '>': 'maior que', '<=': 'no máximo', '<': 'menor que'};

// Mensagem de cada padrão (pattern), pelo nome do $defs ou do campo no schemaPath.
const PADROES = [
  ['/$defs/dataHora/', 'deveria ser data e hora ISO 8601 com fuso, por exemplo 2026-11-14T10:22:00-03:00 (P3)'],
  ['/$defs/data/', 'deveria ser uma data AAAA-MM-DD'],
  ['/$defs/idOrigem/', 'id de origem inválido: use só letras, números e . _ : - (até 100 caracteres)'],
  ['/$defs/codigo/', 'código inválido: use minúsculas, números e sublinhado, começando por letra'],
  ['/$defs/linkOficial/', 'link não aceito: só https nos domínios oficiais estratoperfis.com.br, rhoageo.com e phreatica.com (P9)'],
  ['/properties/version/', 'versão não aceita: este validador lê a série 1.x.y; uma versão 2 é outro formato (P7)'],
  ['/properties/schema/', 'endereço do schema inválido: deveria terminar em /schema/1.x.json'],
  ['/properties/cas/', 'número CAS inválido: use o formato 71-43-2'],
];

/** Mensagem do P8 (campo proibido), igual no schema e na conferência em profundidade. */
export const mensagemCampoProibido = (nome) =>
  `o campo "${nome}" não pode ir no arquivo: fotos, logo, nome de técnico e registro profissional ficam fora (P8)`;

/** "/features/0/properties/kind" -> "features[0].properties.kind". */
export function caminhoLegivel(ponteiro) {
  if (!ponteiro) return '(raiz)';
  const partes = ponteiro.split('/').slice(1).map((p) => p.replaceAll('~1', '/').replaceAll('~0', '~'));
  let texto = '';
  for (const p of partes) texto += /^[0-9]+$/.test(p) ? `[${p}]` : texto ? `.${p}` : p;
  return texto;
}

/** Caminho a partir de uma lista de partes (texto ou índice). */
export function caminhoDe(partes) {
  let texto = '';
  for (const p of partes) texto += typeof p === 'number' ? `[${p}]` : texto ? `.${p}` : p;
  return texto || '(raiz)';
}

function nomeTipos(tipo) {
  const lista = Array.isArray(tipo) ? tipo : String(tipo).split(',');
  return lista.map((t) => TIPOS[t] ?? t).join(' ou ');
}

function valor(v) {
  const texto = JSON.stringify(v);
  return texto && texto.length > 60 ? `${texto.slice(0, 57)}...` : texto;
}

function traduzir(e) {
  const p = e.params ?? {};
  switch (e.keyword) {
    case 'required':
      return {caminho: caminhoLegivel(e.instancePath), mensagem: `falta o campo obrigatório "${p.missingProperty}"`};
    case 'type':
      return {mensagem: `deveria ser ${nomeTipos(p.type)}`};
    case 'enum':
      return {mensagem: `valor ${valor(e.data)} não aceito; use um destes: ${p.allowedValues.join(', ')}`};
    case 'const':
      return {mensagem: `deveria ser ${valor(p.allowedValue)}`};
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum':
      return {mensagem: `deveria ser ${COMPARACAO[p.comparison] ?? p.comparison} ${p.limit} (veio ${valor(e.data)})`};
    case 'maxLength':
      return {mensagem: `texto longo demais: no máximo ${p.limit} caracteres (P9)`};
    case 'minLength':
      return {mensagem: `texto curto demais: no mínimo ${p.limit} caractere(s)`};
    case 'maxItems':
      return {mensagem: `lista longa demais: no máximo ${p.limit} itens (P9)`};
    case 'minItems':
      return {mensagem: `lista curta demais: no mínimo ${p.limit} item(ns)`};
    case 'pattern': {
      const achado = PADROES.find(([trecho]) => e.schemaPath.includes(trecho));
      return {mensagem: achado ? achado[1] : `formato inválido (padrão ${p.pattern})`};
    }
    case 'propertyNames':
      return {
        caminho: caminhoLegivel(e.instancePath),
        mensagem: mensagemCampoProibido(p.propertyName),
      };
    default:
      return {mensagem: `não segue o schema (${e.keyword}: ${e.message})`};
  }
}

/** Erros do Ajv (com verbose) -> [{caminho, mensagem}], sem repetição e sem o ruído dos ramos anyOf/if. */
export function traduzirErrosAjv(erros) {
  const saida = [];
  const vistos = new Set();
  for (const e of erros ?? []) {
    // Ruído: o resumo de anyOf/if, o ramo "nulo" de um campo que aceita nulo e o "not" de dentro do propertyNames.
    if (e.keyword === 'anyOf' || e.keyword === 'if') continue;
    if (e.keyword === 'type' && String(e.params?.type) === 'null') continue;
    if (e.keyword === 'not' && e.schemaPath.includes('/propertyNames/')) continue;
    const t = traduzir(e);
    const item = {caminho: t.caminho ?? caminhoLegivel(e.instancePath), mensagem: t.mensagem};
    const chave = `${item.caminho}|${item.mensagem}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(item);
  }
  return saida;
}
