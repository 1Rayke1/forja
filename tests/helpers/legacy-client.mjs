/* Cliente ANTERIOR ao protocolo de sincronização, congelado em
   tests/fixtures/legacy-client (cópias byte a byte da base 0ac4521).

   O harness serve esses arquivos no lugar dos atuais quando a janela é
   iniciada com `{ root: legacyRoot }`: é o mesmo site, com o código antigo.
   Serve para testar "cliente antigo" e "aba antiga" de verdade, sem simular
   o comportamento do código antigo no servidor. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const legacyRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/legacy-client');
export const LEGACY_FILES = Object.freeze([
  'assets/js/forja-core.js',
  'assets/js/forja-auth.js',
  'assets/js/forja-auth-data.js',
  'assets/js/forja-cloud.js',
]);
