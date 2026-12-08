/* Modos do teste SQL, sem PostgreSQL. Não valida o SQL: só comprova que a
   ausência de PostgreSQL não vira aprovação — o modo estrito (e CI) falha com
   saída 2, e o modo local apenas informa PENDENTE, sem nenhuma indicação de
   aprovação. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./sync-protocol-sql.test.mjs', import.meta.url));
const PENDING = 'PENDENTE (não é aprovação)';
/* Indicação de aprovação fora de contexto negativo: "OK" como palavra e
   "aprovado/aprovada/aprovação" sem um "não" antes. "não é aprovação", "não
   foi aprovado" e "não está OK" não contam. */
const negated = /n[ãa]o\s+(?:(?:é|e|foi|está|esta|será|sera|seria)\s+)?(?:uma\s+)?(?:aprovad[oa]s?|aprovaç[ãa]o|ok)\b/gi;
const approvalHint = (text) => {
  const rest = text.replace(negated, ' ');
  return /\bOK\b/i.test(rest) || /aprovad|aprovaç/i.test(rest) || /SQL do protocolo \(PostgreSQL isolado\)/.test(rest);
};
const acceptsPending = (text) => text.includes(PENDING) && !approvalHint(text);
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
assert.doesNotMatch(output(result), /PENDENTE/);
assert.equal(approvalHint(output(result)), false, 'o modo estrito não pode imprimir indicação de aprovação:\n' + output(result));

// 2. CI é estrito por padrão: PENDENTE não pode ser tratado como aprovação.
result = run({ FORJA_TEST_PG_STRICT: '', CI: 'true' });
assert.equal(result.status, 2, 'CI sem PostgreSQL deve sair com 2:\n' + output(result));
assert.match(result.stderr, /FALHOU \(modo estrito\)/);
assert.doesNotMatch(output(result), /PENDENTE/);
assert.equal(approvalHint(output(result)), false, 'CI não pode imprimir indicação de aprovação:\n' + output(result));

// 3. Local: informa a pendência, sai com 0 e não apresenta aprovação.
result = run({ FORJA_TEST_PG_STRICT: '', CI: '' });
assert.equal(result.status, 0, 'modo local sem PostgreSQL deve sair com 0:\n' + output(result));
assert.match(result.stdout, /PENDENTE \(não é aprovação\)/);
assert.equal(approvalHint(output(result)), false, 'o modo local não pode imprimir indicação de aprovação:\n' + output(result));

// 4. Regressões: PENDENTE acompanhado de indicação de aprovação não é pendente válido.
for (const misleading of [`${PENDING}: APROVADO`, `${PENDING}: OK`])
  assert.equal(acceptsPending(misleading), false, 'saída enganosa aceita como pendente: ' + misleading);
assert.equal(
  acceptsPending(`${PENDING}: sem PostgreSQL isolado. O SQL do protocolo não foi validado nesta execução.`),
  true,
  'a pendência legítima continua aceita',
);
assert.equal(acceptsPending(`${PENDING}: o SQL não foi aprovado nesta execução.`), true, 'negação não é indicação de aprovação');

console.log(
  'Modos do teste SQL: estrito e CI falham sem PostgreSQL (saída 2); local marca PENDENTE (não é aprovação) ' +
    'e rejeita qualquer indicação de aprovação. O SQL do protocolo NÃO foi validado por este auto-teste.',
);
