// Copia utm.js e hidraulica.js da biblioteca geotecnia-br (MIT) para src/vendor/, no monorepo estrato-opensource.
//
//   node scripts/sincronizar-geotecnia.mjs
//
// A cópia existe para o repositório geo-exchange funcionar sozinho depois de publicado.
// Pendência: a fonte de UTM decidida para o ecossistema é a sirgas2000-utm (D7), que ainda não está nesta pasta.
// Quando ela estiver publicada, troque esta cópia pela dependência dela.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGEM = join(RAIZ, '..', 'geotecnia-br', 'js', 'src');
export const DESTINO = join(RAIZ, 'src', 'vendor');
export const ARQUIVOS = ['utm.js', 'hidraulica.js'];

export function cabecalho(nome) {
  return (
    `// Cópia da biblioteca geotecnia-br (MIT), em geotecnia-br/js/src/${nome}.\n` +
    '// Não edite aqui: rode node scripts/sincronizar-geotecnia.mjs depois de mudar a biblioteca.\n'
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const nome of ARQUIVOS) {
    const texto = readFileSync(join(ORIGEM, nome), 'utf8');
    writeFileSync(join(DESTINO, nome), cabecalho(nome) + texto, 'utf8');
    console.log('Copiado:', nome);
  }
}
