/* Modos do teste SQL, sem PostgreSQL. Não valida o SQL: só comprova que a
   ausência de PostgreSQL não vira aprovação — o modo estrito (e CI) falha com
   saída 2, e o modo local apenas informa PENDENTE, sem mensagem de aprovação. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./sync-protocol-sql.test.mjs', import.meta.url));
const approval = /SQL do protocolo \(PostgreSQL isolado\)|\bOK\b/;
const run = (env) => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    timeout: 60000,
    env: {
      ...process.env,
      FORJA_TEST_PG_BIN: '',
      FORJA_TEST_PG_URI: '',
      FORJA_TEST_PG_URI_ALLOW: '',
      FORJA_TEST_PG_FAIL_AFTER: '',
      ...env,
    },
  });
  if (result.error) throw result.error;
  return result;
};
const output = (result) => result.stdout + result.stderr;

// 1. Estrito: sem PostgreSQL é falha.
let result = run({ FORJA_TEST_PG_STRICT: '1', CI: '' });
assert.equal(result.status, 2, 'modo estrito sem PostgreSQL deve sair com 2:\n' + output(result));
assert.match(result.stderr, /FALHOU \(modo estrito\)/);
assert.doesNotMatch(output(result), /PENDENTE|\bOK\b/);

// 2. CI é estrito por padrão: PENDENTE não pode ser tratado como aprovação.
result = run({ FORJA_TEST_PG_STRICT: '', CI: 'true' });
assert.equal(result.status, 2, 'CI sem PostgreSQL deve sair com 2:\n' + output(result));
assert.match(result.stderr, /FALHOU \(modo estrito\)/);
assert.doesNotMatch(output(result), /PENDENTE|\bOK\b/);

// 3. Local: informa a pendência, sai com 0 e não apresenta aprovação.
result = run({ FORJA_TEST_PG_STRICT: '', CI: '' });
assert.equal(result.status, 0, 'modo local sem PostgreSQL deve sair com 0:\n' + output(result));
assert.match(result.stdout, /PENDENTE \(não é aprovação\)/);
assert.doesNotMatch(output(result), approval);

console.log(
  'Modos do teste SQL: estrito e CI falham sem PostgreSQL (saída 2); local marca PENDENTE (não é aprovação). ' +
    'O SQL do protocolo NÃO foi validado por este auto-teste.',
);
