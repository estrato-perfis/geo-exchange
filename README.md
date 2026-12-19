# geo-exchange

O **geo-exchange** é um arquivo comum, com extensão `.geo.json`, para trocar dados de campo entre três sistemas brasileiros: o [Estrato Perfis](https://estratoperfis.com.br) (furos, poços e monitoramento), o [Rhoa Geo](https://rhoageo.com) (eletrorresistividade) e o [Phreatica](https://phreatica.com) (hidroquímica). Ele leva furos, poços, construção, litologia, níveis d'água, o mapa potenciométrico, a geofísica (SEV e caminhamento) e, desde a 1.1, amostras e resultados de laboratório, ensaios hidráulicos, prazos da área e perfis do terreno. É um GeoJSON válido (RFC 7946): abre direto no QGIS, sem plugin.

Este repositório tem o **JSON Schema** das versões 1.0 (`schema/1.0.json`) e **1.1** (`schema/1.1.json`), **exemplos fictícios** (`exemplos/`) e um **validador** pequeno em JavaScript, com mensagens em português.

> Todos os exemplos são **fictícios**: nomes, coordenadas, camadas e medidas foram inventados e não representam nenhum local, cliente ou pessoa real. Não servem para projeto.

Para citar: [DOI 10.5281/zenodo.24327375](https://doi.org/10.5281/zenodo.24327375).

## O que é o formato?

Um `FeatureCollection` GeoJSON com um cabeçalho `geo_exchange` e blocos extras na raiz:

```jsonc
{
  "type": "FeatureCollection",
  "geo_exchange": {
    "schema": "https://estrato-perfis.github.io/geo-exchange/schema/1.1.json",
    "version": "1.1.0",
    "source": { "app": "estrato-perfis", "app_version": "2026-11-14", "exported_at": "2026-11-14T10:22:00-03:00",
                "project": { "id": "…", "name": "Projeto demonstrativo", "client": "Cliente exemplo" } },
    "vertical_reference": "local"           // local | imbituba | arbitraria
  },
  "features": [ … ],                        // pontos e linhas
  "water_levels": [ … ],                    // leituras de N.A.
  "potentiometric_surfaces": [ … ],         // mapa do fluxo
  "geophysics": [ … ],                      // sev_1d e ert_2d
  "samples": [ … ],                         // amostras (1.1)
  "results": [ … ],                         // resultados de laboratório e de campo (1.1)
  "hydraulic_tests": [ … ],                 // ensaios hidráulicos: K, T, S (1.1)
  "obligations": [ … ],                     // prazos da área (1.1)
  "terrain_profiles": [ … ]                 // perfis do terreno (1.1)
}
```

- **Coordenadas:** a `geometry` vai sempre em longitude e latitude WGS 84, como manda o GeoJSON. As coordenadas no sistema de origem (por exemplo, SIRGAS 2000 / UTM 22S, EPSG 31982) vão em `properties.native_xy`, com o EPSG. Na linha de caminhamento, `native_xy` é o início da linha.
- **Unidades SI:** metros; **profundidade positiva para baixo** a partir do terreno; cota em metros; resistividade em Ω·m; diâmetros em milímetros; data em `AAAA-MM-DD`; data e hora em ISO 8601 **com fuso** (`2026-11-14T10:22:00-03:00`).
- **Tipos de ponto (`kind`):** `borehole` (sondagem), `monitoring_well` (poço de monitoramento), `vapor_well`, `piezometer`, `supply_well`, `sev`, `ert_line` (LineString) e `sample_point`.

## Quais são os blocos e quem grava cada um?

| Bloco | O que leva | Estrato | Rhoa | Phreatica |
|---|---|---|---|---|
| `features`, tipo furo ou poço | Ponto, cota, construção (filtro, pré-filtro, bentonita, selo de superfície), litologia, N.A. da perfuração | **Grava** e lê | Lê, para calibrar a SEV com o furo | Lê |
| `features`, tipo SEV ou linha de caminhamento | Ponto da SEV; linha (LineString) do caminhamento | Lê | **Grava** e lê | Lê |
| `water_levels` | Leituras de N.A. por campanha, com carga e fase livre | **Grava** e lê | Lê | Grava (N.A. medido na amostragem) e lê |
| `potentiometric_surfaces` | Isolinhas, direção e gradiente do fluxo | **Grava** | — | Lê (pluma sobre o fluxo) |
| `geophysics` | Camadas da SEV (`sev_1d`), modelo 2D do caminhamento (`ert_2d`) | Lê | **Grava** | Lê |
| `samples` e `results` (1.1) | Amostras (ponto, data, matriz, tipo: normal, duplicata, brancos) e resultados (parâmetro, CAS, valor, `<` ou `=`, LQ, unidade, fração, laboratório ou campo) | Lê (símbolo do poço pelo resultado) | Lê (condutividade e cloreto ao lado do caminhamento) | **Grava** e lê |
| `hydraulic_tests` (1.1) | Resultado do ensaio: K, T, S ou vazão específica, trecho ensaiado e a biblioteca que fez a conta | **Grava** | — | Lê (velocidade e tempo de trânsito da pluma) |
| `obligations` (1.1) | Prazos da área como o usuário informou: campanha, relatório, renovação de licença ou outorga, com recorrência | Grava os seus | Grava os seus | **Dona da agenda**: grava e lê |
| `geophysics` com data (1.1) | A mesma linha de caminhamento em datas diferentes (`measured_at`) e, se houver, a cargabilidade | Lê (fundo da seção) | **Grava** | Lê |
| `terrain_profiles` (1.1) | Distância e cota ao longo de uma linha | Grava e lê | Grava e lê | — |

Num arquivo 1.0, `samples` e `results` continuam só listas (eram reservados). Na 1.1 eles têm schema.

Cada produto grava só o que é dele e lê o que precisa dos outros: são 3 leitores e 3 gravadores de um formato só, e não 6 formatos de dupla.

## Princípios

1. **Dono da verdade.** Cada dado tem um dono:
   - o Estrato, dos furos, poços, construção, litologia, N.A. e potenciometria;
   - o Rhoa, da SEV e do caminhamento;
   - o Phreatica, das amostras e dos resultados.
2. **Cópia somente leitura.** Quem importa não vira dono. O dado que veio de outro produto fica como cópia somente leitura, com o selo de origem e, se houver, o link de volta (`properties.links`). Para corrigir, corrige-se na origem e exporta-se de novo.
3. **Observado ≠ interpretado.** Toda camada de litologia traz `basis`. É `observed` no furo e `interpreted_geophysics` na camada da SEV, que é sugerida pela resistividade. No bloco `geophysics`, o schema só aceita `interpreted_geophysics`.
4. **Idempotência por `origin`.** Cada registro traz `origin: {app, id}`, o produto e o id dele na origem. Ao importar, o par é a chave: se já existe, a cópia é atualizada; se não, é criada. Importar o mesmo arquivo duas vezes não duplica nada.

Além desses:

- **Campos desconhecidos são aceitos.** O leitor ignora sem erro o que não conhece (P7). Nenhum objeto do schema fecha os campos.
- **Sem dado pessoal por padrão** (P8). Ficam fora fotos, logo, nome do técnico e registro profissional; cliente e projeto ficam.
- **Medição, não julgamento** (P10, desde a 1.1). Amostras, resultados e ensaios levam o número, a unidade e a fonte; nunca limite de norma, "excede", "conforme", "contaminado" ou classe de risco. Cada produto compara com a sua base normativa, na versão dela.
- **Tipo certo em toda referência** (P11, desde a 1.1). A leitura de N.A. e o ensaio apontam para poço ou furo; a amostra, para poço, furo ou `sample_point`; a SEV, para um `sev`; o caminhamento e o perfil do terreno, para um `ert_line`.
- **Limites na leitura** (P9). São estes:
  - 5 MB por arquivo (até 10 MB na 1.1 quando há resultados de laboratório), 500 pontos, 20 000 leituras, 5 000 amostras e 50 000 resultados;
  - texto com tamanho máximo;
  - links só para `estratoperfis.com.br`, `rhoageo.com` e `phreatica.com`, em https.

### Identidade de cada registro

| Bloco | O que identifica o registro |
|---|---|
| `features` | `properties.origin` (app + id) |
| `water_levels` | poço (`point`) + campanha (`campaign.origin`) + `measured_at` |
| `potentiometric_surfaces` | campanha (`campaign.origin`) |
| `geophysics` | `kind` + ponto da SEV (`point`) ou linha (`line`); no `ert_2d` com data (1.1), linha + `measured_at` |
| `samples`, `hydraulic_tests`, `obligations`, `terrain_profiles` (1.1) | `origin` |
| `results` (1.1) | amostra + parâmetro (CAS ou nome) + fração + `expressed_as` + `source` |

As leituras, os mapas e a geofísica apontam para pontos pelo `origin`, e esses pontos precisam estar em `features` no mesmo arquivo.

## Qual é a regra da versão?

O formato usa versão semântica, declarada pelo gravador em `geo_exchange.version`:

- **versão menor** (1.1, 1.2…): só acrescenta campo opcional, então todo arquivo 1.0 continua válido;
- **versão maior** (2.0): quebra a compatibilidade.

Um leitor da série 1 aceita **qualquer 1.x.y** e ignora os campos que não conhece. O schema `1.0.json` aceita `version` de `1.0.0` a `1.x.y`; uma versão `2.x` é recusada, porque é outro formato.

**Qual schema o validador usa:** o da versão declarada no arquivo. Um arquivo `1.0.x` é conferido com o schema 1.0, do mesmo jeito de antes; um `1.1.x` (ou uma 1.2 futura) com o schema 1.1. O que a 1.1 endureceu (P8 em profundidade, tipo certo nas leituras e nos mapas, leitura repetida pelo instante, EPSG fora do Brasil) é **erro** num arquivo 1.1 e só **aviso** num 1.0, para não quebrar arquivo já gravado.

## Como validar?

Precisa do Node 18 ou mais novo.

```bash
npm install
```

Para validar um ou mais arquivos:

```bash
node bin/validar.mjs exemplos/estrato-furos-e-pocos.geo.json
```

Sai com código 0 se todos forem válidos, mesmo com avisos; 1 se algum tiver erro; e 2 se faltar o arquivo. Os avisos aparecem com `!`:

```text
OK  exemplos/aviso-fora-do-brasil.geo.json (1 aviso)
  ! aviso: features[0].geometry.coordinates: coordenada [-71.3, -41.15] fora da área do Brasil (…); confira se está certa
```

A saída do exemplo inválido começa assim:

```text
ERRO  exemplos/invalido-de-proposito.geo.json (15 problemas)
  - geo_exchange.version: versão não aceita: este validador lê a série 1.x.y; uma versão 2 é outro formato (P7)
  - features[0].properties: o campo "fotos" não pode ir no arquivo: fotos, logo, nome de técnico e registro profissional ficam fora (P8)
  - features[0].properties.kind: valor "poco" não aceito; use um destes: borehole, monitoring_well, …
```

Para rodar os testes:

```bash
node --test
```

No código (ESM):

```js
import {validarCompleto, validar, formatarErros} from './src/index.js';

const {erros, avisos} = validarCompleto(objeto);   // erros vazio = arquivo válido
if (erros.length) console.log(formatarErros(erros));
if (avisos.length) console.log(formatarErros(avisos));
// cada item é {caminho: 'features[0].properties.kind', mensagem: 'valor "poco" não aceito; …'}

// Forma antiga, que continua valendo: validar() devolve a lista de erros,
// e os avisos vão junto, na propriedade .avisos da lista.
const lista = validar(objeto);   // [] quando o arquivo é válido, mesmo com avisos
lista.avisos;                    // [{caminho, mensagem}, …]
```

- **Erro:** o arquivo é inválido.
- **Aviso:** o arquivo é válido, mas algo merece conferência. Cada produto decide, na importação, se aceita, se pede confirmação ou se recusa.

A propriedade `.avisos` não é enumerável: não aparece ao percorrer a lista, ao convertê-la em JSON nem ao compará-la com `[]`. Assim, quem já usava `validar()` não percebe diferença.

`validarTextoCompleto(texto)` e `validarTexto(texto)` também conferem o tamanho (5 MB) e se o texto é JSON. `validarSoSchema(objeto)` roda só o JSON Schema.

**Em outra linguagem**, qualquer validador de JSON Schema draft 2020-12 serve para o schema. Em Python, por exemplo, o `jsonschema` (`Draft202012Validator`) dá o mesmo resultado nos exemplos. As conferências extras abaixo existem só neste validador em JavaScript.

### O que o validador confere além do schema

O JSON Schema não compara um valor com outro. Por isso o validador faz estas conferências depois do schema:

- os pares `origin` são únicos, assim como a identidade de cada bloco (tabela acima);
- `top_m` é menor que `bottom_m` na litologia, no filtro, no pré-filtro, na bentonita e nas camadas da SEV, e nada passa da profundidade final do furo;
- as camadas não se sobrepõem (lacuna é aceita, por exemplo um trecho sem recuperação), e só a última camada da SEV (o semiespaço) tem `bottom_m` nulo;
- a `geometry` está em longitude e latitude válidas. A longitude vai de -180 a 180 e a latitude, de -90 a 90. Fora disso a coordenada é impossível e dá **erro**, com uma dica quando parece UTM;
- a coordenada válida que cai fora de uma caixa larga em volta do Brasil (longitude de -75 a -28, latitude de -35 a 6) dá só **aviso**, pela decisão G10. O mesmo vale quando a ordem parece trocada. O arquivo continua válido, e cada produto pode recusar o ponto na importação, se quiser. A caixa é larga de propósito: cobre o Uruguai, o Paraguai e partes dos vizinhos;
- o `native_xy` bate com a `geometry`, com tolerância de 1 m; a diferença é **erro** mesmo quando a coordenada está fora do Brasil. A conferência vale para o SIRGAS 2000 / UTM (EPSG 31972 a 31976 e 31978 a 31985; desde a 1.1, também 31965 a 31971 e 31977) e para as geográficas SIRGAS 2000 (4674) e WGS 84 (4326). Num arquivo 1.1, outro EPSG dá **aviso** de que não foi conferido;
- as leituras, os mapas, a geofísica, as amostras, os ensaios, os prazos e os perfis do terreno apontam para pontos que estão em `features`, e do tipo certo (P11);
- a leitura de N.A. repetida é reconhecida pelo **instante**, em qualquer fuso (`09:10-03:00` e `12:10Z` são a mesma hora);
- a malha do `ert_2d` fecha:
  - `rho[iz][ix]` tem uma linha por intervalo de `z_edges` e uma célula por intervalo de `x_edges`;
  - as bordas são crescentes;
  - `surface_elevation` tem um valor por borda x;
- nenhum texto, nem em campo desconhecido, traz arquivo embutido (`data:`) ou passa de 10 000 caracteres;
- os campos proibidos pelo P8 não aparecem em **nenhum nível** do arquivo (1.1);
- nenhum campo de julgamento em amostras, resultados e ensaios (P10, 1.1);
- o resultado aponta para uma amostra do arquivo; com `qualifier` `=` ou `>`, o valor é um número; LD maior que o LQ dá aviso;
- o ensaio hidráulico tem pelo menos um de K, T ou vazão específica; o perfil do terreno tem distâncias crescentes; a cargabilidade tem a mesma malha de `rho`;
- o endereço do schema com o marcador antigo `ORGANIZACAO` dá aviso.

## Exemplos

| Arquivo | O que mostra |
|---|---|
| [`estrato-furos-e-pocos.geo.json`](exemplos/estrato-furos-e-pocos.geo.json) | Um poço de monitoramento (com filtro, pré-filtro, bentonita e selo) e uma sondagem, gravados pelo Estrato |
| [`estrato-rede-e-campanha.geo.json`](exemplos/estrato-rede-e-campanha.geo.json) | Rede de 4 poços, uma campanha de N.A. (com um poço seco) e o mapa potenciométrico com isolinhas, direção e gradiente |
| [`rhoa-sev-e-caminhamento.geo.json`](exemplos/rhoa-sev-e-caminhamento.geo.json) | Uma SEV com 3 camadas interpretadas e uma linha de caminhamento com o modelo 2D, gravadas pelo Rhoa |
| [`misto-estrato-e-rhoa.geo.json`](exemplos/misto-estrato-e-rhoa.geo.json) | Um poço do Estrato com leitura em fase livre, a cópia somente leitura da SEV do Rhoa, os blocos reservados vazios e um campo desconhecido, que o leitor ignora |
| [`aviso-fora-do-brasil.geo.json`](exemplos/aviso-fora-do-brasil.geo.json) | Válido com aviso: uma SEV fictícia na Patagônia, fora da área do Brasil |
| [`invalido-de-proposito.geo.json`](exemplos/invalido-de-proposito.geo.json) | Inválido de propósito, com 15 erros e nenhum aviso, para o teste |
| [`1.1-phreatica-amostras-e-resultados.geo.json`](exemplos/1.1-phreatica-amostras-e-resultados.geo.json) | **1.1.** Campanha da Phreatica: amostra, duplicata, branco de viagem e água superficial; resultados de laboratório (`=` e `<`, nitrato como N) e de campo; o N.A. medido antes da coleta |
| [`1.1-estrato-ensaios-hidraulicos.geo.json`](exemplos/1.1-estrato-ensaios-hidraulicos.geo.json) | **1.1.** Slug test (K) num poço de monitoramento, bombeamento (T, S) e teste escalonado (vazão específica) num poço tubular, unidade aquífera e o prazo da campanha de N.A. |
| [`1.1-rhoa-caminhamento-no-tempo.geo.json`](exemplos/1.1-rhoa-caminhamento-no-tempo.geo.json) | **1.1.** A mesma linha de caminhamento em duas datas, com cargabilidade na segunda, e o perfil do terreno |
| [`1.1-phreatica-agenda-e-pontos-planejados.geo.json`](exemplos/1.1-phreatica-agenda-e-pontos-planejados.geo.json) | **1.1.** Dois poços planejados (`planned`) e a agenda da área: campanha semestral, relatório, renovação da licença |
| [`1.1-invalido-de-proposito.geo.json`](exemplos/1.1-invalido-de-proposito.geo.json) | **1.1.** Inválido de propósito, com 10 erros das regras novas (P8 em profundidade, P10, P11, resultado sem amostra, leitura repetida em outro fuso…) |

Menos no exemplo de aviso, as coordenadas foram escolhidas em SIRGAS 2000 / UTM 22S (EPSG 31982), numa região plausível de Florianópolis (SC). Elas foram convertidas para longitude e latitude com a biblioteca [`geotecnia-br`](https://github.com/estrato-perfis/geotecnia-br). O gradiente usa o plano por três poços da mesma biblioteca. Para regerar os exemplos:

```bash
node scripts/gerar-exemplos.mjs
```

### Como abrir no QGIS?

Arraste o `.geo.json` para o QGIS, ou use **Camada → Adicionar camada → Adicionar camada vetorial**. O QGIS mostra os pontos e as linhas de `features` com as propriedades e ignora os blocos extras.

## Dependência

O validador usa o **[Ajv](https://ajv.js.org) 8.20.0** (MIT), na versão exata, com o `package-lock.json`. Ele foi escolhido por três motivos:

- é o validador de JSON Schema mais usado em JavaScript;
- implementa o draft 2020-12 inteiro;
- compila o schema sem acesso à rede e tem só 4 dependências pequenas.

Escrever um validador próprio seria mais código para manter e mais chance de divergir da especificação. As mensagens do Ajv são traduzidas para o português em `src/mensagens.js`.

A conversão UTM e o gradiente vêm de uma cópia de `utm.js` e `hidraulica.js` da `geotecnia-br`, em `src/vendor/`, para o repositório funcionar sozinho. Para atualizar a cópia, rode `node scripts/sincronizar-geotecnia.mjs`; um teste confere que ela está igual à biblioteca. A fonte de UTM decidida para o ecossistema é a `sirgas2000-utm`. Quando ela for publicada, a cópia dá lugar a ela.

## Endereço do schema

Os schemas ficam no GitHub Pages da organização do Estrato: `https://estrato-perfis.github.io/geo-exchange/schema/1.0.json` (no ar desde 15/11/2026) e `https://estrato-perfis.github.io/geo-exchange/schema/1.1.json` (no ar quando a release 1.1.0 for publicada). O gravador escreve no campo `geo_exchange.schema` o endereço da versão que gravou.

## Licenças

O repositório tem duas licenças, porque são dois tipos de obra:

- **O schema (`schema/`) e os exemplos (`exemplos/`) estão em [CC0 1.0](LICENSE-CC0)** (domínio público). Um formato de troca só funciona se qualquer pessoa puder copiá-lo, embuti-lo no próprio sistema e derivar dele sem pedir nada nem carregar aviso de licença.
- **O código (`src/`, `bin/`, `scripts/` e `test/`) está em [MIT](LICENSE)**, a mesma licença das outras bibliotecas do Estrato. A cópia da `geotecnia-br` em `src/vendor/` também é MIT.

Para citar, use o `CITATION.cff` (autor: Estrato Perfis).

---

Apoio à troca de dados: nada aqui substitui a norma técnica nem o responsável técnico.
