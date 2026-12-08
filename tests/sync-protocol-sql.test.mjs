/* SQL do protocolo de sincronização em PostgreSQL ISOLADO (nunca no Supabase real).
   Aplica 01-observacao.sql, 02-enforcement.sql e 00-remover.sql em um banco
   descartável, com as tabelas que o cliente grava (lista derivada do codec), e
   confere: privilégios mínimos, observação sem identificador de conta,
   enforcement, marcador FJ001, independência de data.format, bypass de sessão
   sem PostgREST, papéis não donos, rollback e as regressões que provam que
   objetos preexistentes não são apagados e que o caminho de falha limpa só o
   que a execução criou.

   Uso (um dos dois):
     FORJA_TEST_PG_BIN=/usr/lib/postgresql/16/bin npm run test:cloud:protocol:sql
     FORJA_TEST_PG_URI=postgresql://... FORJA_TEST_PG_URI_ALLOW=1 npm run test:cloud:protocol:sql
   Sem nenhum dos dois, o teste marca a validação como PENDENTE e sai com 0.
   Com FORJA_TEST_PG_STRICT=1 (ou em CI) a ausência de PostgreSQL é FALHA.
   PENDENTE nunca é aprovação. Os modos são conferidos por
   tests/sync-protocol-sql-modes.test.mjs, que roda sem PostgreSQL.

   Saídas: 0 aprovado · 1 falhou · 2 não executado (indisponível ou mal configurado).
   No modo FORJA_TEST_PG_URI o teste cria e remove as próprias tabelas em public;
   o opt-in é obrigatório e a limpeza só remove o que o teste criou.

   FORJA_TEST_PG_FAIL_AFTER=observacao é um gancho só de teste: faz o teste
   falhar logo depois de criar as funções, para a regressão do caminho de
   falha. Qualquer outro valor é ignorado. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { SYNC_PROTOCOL_TABLES } from './helpers/auth-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sqlDir = path.resolve(here, '../supabase/protocolo-sincronizacao');
const source = (relative) => fs.readFileSync(path.resolve(here, '..', relative), 'utf8');
const truthy = (value) => /^(1|true|yes|on)$/i.test(String(value ?? '').trim());
const bin = process.env.FORJA_TEST_PG_BIN || '';
const uri = process.env.FORJA_TEST_PG_URI || '';
const allowUri = truthy(process.env.FORJA_TEST_PG_URI_ALLOW);
const ci = process.env.CI !== undefined && !/^(0|false|no|off|)$/i.test(process.env.CI.trim());
const strict = truthy(process.env.FORJA_TEST_PG_STRICT) || ci;

/* Tabelas que o cliente grava: sete vêm do codec; a oitava é a cópia inicial
   (forja-auth-data.js). A lista não é digitada aqui: se o cliente passar a
   gravar em outra tabela, este teste falha até o SQL cobri-la. */
const codec = {
  KEYS: {
    profile: 'forja-profile',
    history: 'forja-history',
    routines: 'forja-routines',
    goals: 'forja-goals',
    preferences: 'forja-prefs',
    active: 'forja-active',
    safety: 'forja-safety',
  },
  isAccountDataKey: (key) => key.startsWith('forja-') && !key.startsWith('forja-auth-'),
};
runInNewContext(source('assets/js/forja-cloud-codec.js'), { window: { Forja: codec } });
const single = codec.cloudCodec.single;
const importTables = [
  ...source('assets/js/forja-auth-data.js').matchAll(
    /\.from\(\s*["']([a-z_]+)["']\s*\)\s*\.\s*(?:upsert|insert|update|delete)\s*\(/g,
  ),
].map((match) => match[1]);
const TABLES = [...new Set([...codec.cloudCodec.tables, ...importTables])].sort();
const FUNCTIONS = ['forja_sync_protocol_guard()', 'forja_sync_protocol_mode()', 'forja_sync_protocol_accepted()'];
const CONFIG = ['forja_sync_protocol_accepted()', 'forja_sync_protocol_mode()'];
const ROLES = ['authenticated', 'service_role'];
const UID = '11111111-1111-4111-8111-111111111111';
/* Nomes que só as regressões usam. A pré-checagem exige que estejam livres:
   o teste nunca altera nem remove um objeto que já existia. */
const REGRESSION_VIEW = 'v_perfis';
const REGRESSION_TABLE = 'sentinela';
const FAILURE_SENTINEL = 'forja_revisao_falha';

const tool = (name) => (bin ? path.join(bin, name) : name);
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
};
let cluster = null;
let connection;
/* Tudo que este teste cria. A limpeza só mexe nesta lista. */
const created = { tables: [], roles: [], functions: [], regression: false, failureSentinel: false };

function stopCluster() {
  if (!cluster) return;
  run(tool('pg_ctl'), ['-D', cluster.data, '-m', 'fast', '-w', 'stop']);
  fs.rmSync(cluster.dir, { recursive: true, force: true });
  cluster = null;
}

/* psql em modo não interativo; devolve saída e erro. */
function psql(sql, { expectError = false } = {}) {
  const result = run(
    tool('psql'),
    [...connection, '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'],
    { input: sql },
  );
  if (expectError ? result.status === 0 : result.status !== 0)
    throw new Error(
      `psql ${expectError ? 'deveria recusar' : 'falhou'} (status ${result.status}):\n${sql}\n${result.stderr}`,
    );
  return result;
}
const scalar = (sql) => psql(sql).stdout.trim();
const apply = (file) => psql(fs.readFileSync(path.join(sqlDir, file), 'utf8'));
/* Transação com cabeçalhos de requisição simulados, como faz o PostgREST. */
const request = (headers, statements, role = '') =>
  `BEGIN;
${role ? `SET LOCAL ROLE ${role};` : ''}
${headers === null ? '' : `SELECT set_config('request.headers', '${JSON.stringify(headers)}', true);`}
${headers === null ? '' : `SELECT set_config('request.jwt.claims', '{"sub":"${UID}","role":"authenticated"}', true);`}
${statements}
COMMIT;`;
const row = `'{"format":1,"rev":"r1","payload":{}}'::jsonb`;
const insert = (table, extra = '') =>
  importTables.includes(table)
    ? `INSERT INTO public.${table} (user_id, checksum, format_version, raw_by_key) VALUES ('${UID}', 'abc', 1, '{}'::jsonb)${extra};`
    : single.has(table)
      ? `INSERT INTO public.${table} (user_id, data) VALUES ('${UID}', ${row})${extra};`
      : `INSERT INTO public.${table} (user_id, id, data) VALUES ('${UID}', 'x', ${row})${extra};`;
const createTable = (table) =>
  importTables.includes(table)
    ? `CREATE TABLE public.${table} (user_id uuid NOT NULL, checksum text NOT NULL, format_version integer NOT NULL, raw_by_key jsonb NOT NULL, created_at timestamptz DEFAULT now(), PRIMARY KEY (user_id, checksum));`
    : single.has(table)
      ? `CREATE TABLE public.${table} (user_id uuid PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz);`
      : `CREATE TABLE public.${table} (user_id uuid NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at timestamptz, PRIMARY KEY (user_id, id));`;
const accepted = { 'x-forja-sync-protocol': '1', authorization: 'Bearer token' };
const refused = () => /ERROR:\s+FJ001: FORJA_SYNC_PROTOCOL_INCOMPATIBLE/;
const triggerCount = () =>
  scalar(`SELECT count(*) FROM pg_trigger WHERE tgname = 'forja_sync_protocol_guard' AND NOT tgisinternal;`);
/* Todos os privilégios do schema public, para comparar antes e depois. */
const fingerprint = () =>
  scalar(`
    SELECT coalesce(string_agg(entry, E'\\n' ORDER BY entry COLLATE "C"), '') FROM (
      SELECT 'schema public ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type AS entry
      FROM pg_namespace n
      CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n'::"char", n.nspowner))) a
      LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE n.nspname = 'public'
      UNION ALL
      SELECT 'relation ' || c.relname || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
      FROM pg_class c
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
      LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p', 'S')
      UNION ALL
      SELECT 'function ' || p.proname || ' ' || coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f'::"char", p.proowner))) a
      LEFT JOIN pg_roles r ON r.oid = a.grantee
      WHERE p.pronamespace = 'public'::regnamespace
    ) AS entries;`);
const lines = (text) => new Set(text.split('\n').filter(Boolean));
const difference = (before, after) => ({
  added: [...lines(after)].filter((entry) => !lines(before).has(entry)).sort(),
  removed: [...lines(before)].filter((entry) => !lines(after).has(entry)).sort(),
});
const abort = (message) => {
  throw Object.assign(new Error('ABORTADO: ' + message + ' Nada foi criado nem apagado.'), { aborted: true });
};

function check() {
  /* 0. Contrato: os scripts cobrem exatamente as tabelas que o cliente grava. */
  assert.deepEqual([...SYNC_PROTOCOL_TABLES].sort(), TABLES, 'a fixture do gate simulado cobre as mesmas tabelas');
  const inScript = (file, pattern) => [
    ...fs.readFileSync(path.join(sqlDir, file), 'utf8').matchAll(pattern),
  ].map((match) => match[1]);
  const dropPattern = /^DROP TRIGGER IF EXISTS forja_sync_protocol_guard ON public\.([a-z_]+);$/gm;
  assert.deepEqual(
    [...inScript('01-observacao.sql', dropPattern)].sort(),
    TABLES,
    '01-observacao.sql remove o trigger exatamente das tabelas do cliente',
  );
  assert.deepEqual(
    [...inScript('01-observacao.sql', /^ {2}BEFORE INSERT OR UPDATE OR DELETE ON public\.([a-z_]+)$/gm)].sort(),
    TABLES,
    '01-observacao.sql cria o trigger exatamente nas tabelas do cliente',
  );
  assert.deepEqual(
    [...inScript('00-remover.sql', dropPattern)].sort(),
    TABLES,
    '00-remover.sql remove o trigger exatamente das tabelas do cliente',
  );

  /* 1. Pré-checagem: o teste só cria objetos em um banco onde nada do
        protocolo existe e os nomes das regressões estão livres. Se algo já
        existe, aborta ANTES de qualquer DDL. */
  const preexisting = [
    ...TABLES.filter((table) => scalar(`SELECT to_regclass('public.${table}') IS NOT NULL;`) === 't').map(
      (table) => 'public.' + table,
    ),
    ...FUNCTIONS.filter((name) => scalar(`SELECT to_regprocedure('public.${name}') IS NOT NULL;`) === 't').map(
      (name) => 'public.' + name,
    ),
    ...[REGRESSION_VIEW, REGRESSION_TABLE, FAILURE_SENTINEL].filter(
      (name) => scalar(`SELECT to_regclass('public.${name}') IS NOT NULL;`) === 't',
    ).map((name) => 'public.' + name),
  ];
  if (triggerCount() !== '0') preexisting.push('trigger forja_sync_protocol_guard');
  if (preexisting.length) abort('objetos preexistentes (' + preexisting.join(', ') + ').');
  if (uri) {
    if (
      scalar(
        `SELECT to_regnamespace('auth') IS NOT NULL OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin');`,
      ) === 't'
    )
      abort('o banco informado parece um projeto Supabase; este teste nunca roda no projeto real.');
    if (scalar(`SELECT has_schema_privilege(current_user, 'public', 'CREATE');`) !== 't')
      abort('o usuário informado não pode criar objetos no schema public.');
  }

  /* 2. Banco descartável: papéis e tabelas do contrato, tudo rastreado. */
  const owner = scalar(`SELECT current_user;`);
  for (const role of ROLES) {
    if (scalar(`SELECT count(*) FROM pg_roles WHERE rolname = '${role}';`) !== '0') continue;
    psql(`CREATE ROLE ${role} NOLOGIN;`);
    created.roles.push(role);
  }
  for (const table of TABLES) {
    psql(createTable(table));
    created.tables.push(table);
  }
  psql(`
    ${created.roles.map((role) => `GRANT USAGE ON SCHEMA public TO ${role};`).join('\n')}
    ${TABLES.map((table) => `GRANT SELECT, INSERT, UPDATE, DELETE ON public.${table} TO ${ROLES.join(', ')};`).join('\n')}
  `);

  /* 3. Etapa 1: observação. */
  const before = fingerprint();
  apply('01-observacao.sql');
  // A pré-checagem garante que as três funções não existiam: a partir daqui
  // elas são criação deste teste e a limpeza pode removê-las.
  created.functions = FUNCTIONS.slice();
  // Gancho só de teste: a regressão do caminho de falha encerra aqui.
  if (process.env.FORJA_TEST_PG_FAIL_AFTER === 'observacao')
    throw new Error('falha induzida após 01-observacao.sql');
  const afterObserve = fingerprint();
  assert.equal(triggerCount(), String(TABLES.length));
  assert.equal(scalar(`SELECT public.forja_sync_protocol_mode();`), 'observe');
  assert.equal(scalar(`SELECT public.forja_sync_protocol_accepted()::text;`), '{1}');
  // Escopo mínimo: o script concede apenas EXECUTE nas duas funções de
  // configuração, aos papéis que gravam pela Data API, e não revoga nada.
  // As três funções novas aparecem só com o padrão do PostgreSQL.
  const bare = (name) => name.replace('()', '');
  const defaultAcl = scalar(`
    SELECT coalesce(string_agg(coalesce(r.rolname, 'PUBLIC') || ' ' || a.privilege_type, ','), '')
    FROM aclexplode(acldefault('f'::"char", (SELECT oid FROM pg_roles WHERE rolname = current_user))) a
    LEFT JOIN pg_roles r ON r.oid = a.grantee;`)
    .split(',')
    .filter(Boolean)
    .sort();
  const change = difference(before, afterObserve);
  assert.deepEqual(
    change.added,
    [
      ...FUNCTIONS.flatMap((name) => defaultAcl.map((entry) => `function ${bare(name)} ${entry}`)),
      ...ROLES.flatMap((role) => CONFIG.map((name) => `function ${bare(name)} ${role} EXECUTE`)),
    ].sort(),
    '01-observacao.sql concede apenas EXECUTE nas funções de configuração',
  );
  assert.deepEqual(change.removed, [], '01-observacao.sql não revoga nada');
  // A função de trigger fica com o padrão: não é ampliada.
  assert.deepEqual(
    afterObserve.split('\n').filter((entry) => entry.startsWith('function forja_sync_protocol_guard ')).sort(),
    defaultAcl.map((entry) => 'function forja_sync_protocol_guard ' + entry).sort(),
  );
  let result = psql(request({ authorization: 'Bearer token' }, insert('goals')));
  assert.match(
    result.stderr,
    /WARNING:\s+(?:[0-9A-Z]{5}: )?forja_sync_protocol_incompatible: tabela=goals operacao=INSERT recebido=<ausente> aceitos=\{1\}/,
  );
  assert.doesNotMatch(result.stderr, /conta=/, 'o WARNING não registra identificador de conta');
  assert.doesNotMatch(result.stderr, new RegExp(UID), 'o WARNING não registra o UID');
  assert.equal(scalar(`SELECT count(*) FROM public.goals;`), '1', 'em observação nada é bloqueado');
  psql(request(accepted, insert('goals', ' ON CONFLICT DO NOTHING')));
  result = psql(request(accepted, `UPDATE public.goals SET data = '{"format":1,"rev":"r2","payload":{}}'::jsonb;`));
  assert.doesNotMatch(result.stderr, /forja_sync_protocol_incompatible/);

  /* 4. Etapa 2: enforcement. */
  apply('02-enforcement.sql');
  assert.equal(scalar(`SELECT public.forja_sync_protocol_mode();`), 'enforce');
  assert.equal(triggerCount(), String(TABLES.length));
  assert.equal(fingerprint(), afterObserve, '02-enforcement.sql não altera privilégios');
  result = psql(request({ authorization: 'Bearer token' }, insert('goals', ' ON CONFLICT DO NOTHING')), { expectError: true });
  assert.match(result.stderr, refused());
  assert.match(result.stderr, /DETAIL:.*"table" : "goals".*"received" : null.*"accepted" : \["1"\]/);
  assert.match(result.stderr, /HINT:\s+Atualize o aplicativo/);
  assert.equal(scalar(`SELECT count(*) FROM public.goals;`), '1', 'escrita recusada não grava');

  // SQLSTATE exato, conferido por captura dentro de uma transação.
  result = psql(
    request(
      { authorization: 'Bearer token' },
      `DO $$ BEGIN
         INSERT INTO public.goals (user_id, id, data) VALUES ('${UID}', 'y', ${row});
         RAISE EXCEPTION 'não deveria chegar aqui';
       EXCEPTION WHEN SQLSTATE 'FJ001' THEN RAISE NOTICE 'sqlstate=FJ001 mensagem=%', SQLERRM;
       END $$;`,
    ),
  );
  assert.match(result.stderr, /NOTICE:\s+(?:[0-9A-Z]{5}: )?sqlstate=FJ001 mensagem=FORJA_SYNC_PROTOCOL_INCOMPATIBLE/);

  for (const value of ['2', '01', '', '1,2', 'um']) {
    result = psql(request({ 'x-forja-sync-protocol': value }, insert('goals', ' ON CONFLICT DO NOTHING')), { expectError: true });
    assert.match(result.stderr, refused(), 'valor recusado: ' + JSON.stringify(value));
  }

  // O gate não olha o conteúdo: data.format 1 sem cabeçalho é recusado e
  // data.format 2 com cabeçalho é aceito.
  result = psql(
    request({ authorization: 'Bearer token' }, `INSERT INTO public.goals (user_id, id, data) VALUES ('${UID}', 'z', ${row});`),
    { expectError: true },
  );
  assert.match(result.stderr, refused());
  psql(
    request(accepted, `INSERT INTO public.goals (user_id, id, data) VALUES ('${UID}', 'z', '{"format":2,"rev":"r1","payload":{}}'::jsonb);`),
  );

  // INSERT, UPDATE e DELETE, inclusive sem linha afetada.
  psql(request(accepted, `UPDATE public.goals SET updated_at = now() WHERE id = 'z';`));
  result = psql(request({ authorization: 'Bearer token' }, `UPDATE public.goals SET updated_at = now() WHERE id = 'z';`), { expectError: true });
  assert.match(result.stderr, refused());
  result = psql(request({ authorization: 'Bearer token' }, `DELETE FROM public.goals WHERE id = 'inexistente';`));
  assert.doesNotMatch(result.stderr, /FJ001/, 'sem linha afetada o trigger por linha não dispara');
  result = psql(request({ authorization: 'Bearer token' }, `DELETE FROM public.goals WHERE id = 'z';`), { expectError: true });
  assert.match(result.stderr, refused());
  psql(request(accepted, `DELETE FROM public.goals WHERE id = 'z';`));
  assert.equal(scalar(`SELECT count(*) FROM public.goals WHERE id = 'z';`), '0');

  // Todas as tabelas do cliente: sem cabeçalho recusa, com cabeçalho aceita.
  for (const table of TABLES) {
    // BEFORE ROW dispara antes da checagem de unicidade: o INSERT em conflito
    // ainda é recusado quando falta o cabeçalho.
    result = psql(request({ authorization: 'Bearer token' }, insert(table, ' ON CONFLICT DO NOTHING')), { expectError: true });
    assert.match(result.stderr, refused(), 'recusa em ' + table);
    assert.match(result.stderr, new RegExp('"table" : "' + table + '"'));
    psql(request(accepted, insert(table, ' ON CONFLICT DO NOTHING')));
    assert.equal(scalar(`SELECT count(*) FROM public.${table};`), '1', 'aceita em ' + table);
  }

  // Papéis não donos (como authenticated e service_role no Supabase).
  for (const role of ROLES) {
    psql(request(accepted, insert('goals', ' ON CONFLICT DO NOTHING'), role));
    result = psql(request({ authorization: 'Bearer token' }, insert('goals', ' ON CONFLICT DO NOTHING'), role), { expectError: true });
    assert.match(result.stderr, refused(), 'recusa para ' + role);
  }

  // Sessão sem PostgREST (SQL Editor, psql): o gate não se aplica.
  result = psql(request(null, insert('goals', ' ON CONFLICT DO NOTHING')));
  assert.doesNotMatch(result.stderr, /FJ001/);

  /* 5. Privilégio exigido: sem EXECUTE nas funções de configuração, a escrita
        legítima falha com 42501 em vez de passar pelo gate. */
  const configList = CONFIG.map((name) => `public.${name}`).join(', ');
  psql(`REVOKE EXECUTE ON FUNCTION ${configList} FROM PUBLIC, ${ROLES.join(', ')};`);
  result = psql(request(accepted, insert('goals', ' ON CONFLICT DO NOTHING'), 'authenticated'), { expectError: true });
  assert.match(result.stderr, /ERROR:\s+42501: permission denied for function forja_sync_protocol_accepted/);
  // A sessão administrativa não depende dessas funções.
  result = psql(request(null, insert('goals', ' ON CONFLICT DO NOTHING')));
  assert.doesNotMatch(result.stderr, /FJ001|42501/);
  psql(`GRANT EXECUTE ON FUNCTION ${configList} TO PUBLIC, ${ROLES.join(', ')};`);
  assert.equal(fingerprint(), afterObserve, 'os privilégios voltam ao estado anterior');
  psql(request(accepted, insert('goals', ' ON CONFLICT DO NOTHING'), 'authenticated'));
  // A função de trigger não precisa de EXECUTE em tempo de execução.
  psql(`REVOKE EXECUTE ON FUNCTION public.forja_sync_protocol_guard() FROM PUBLIC, ${ROLES.join(', ')};`);
  psql(request(accepted, insert('goals', ' ON CONFLICT DO NOTHING'), 'authenticated'));
  result = psql(request({ authorization: 'Bearer token' }, insert('goals', ' ON CONFLICT DO NOTHING'), 'authenticated'), { expectError: true });
  assert.match(result.stderr, refused());
  psql(`GRANT EXECUTE ON FUNCTION public.forja_sync_protocol_guard() TO PUBLIC;`);
  assert.equal(fingerprint(), afterObserve, 'os privilégios voltam ao estado anterior');

  // Ampliar o conjunto aceito mantém a versão anterior, não altera privilégios
  // e recusa as demais.
  psql(`CREATE OR REPLACE FUNCTION public.forja_sync_protocol_accepted() RETURNS text[] LANGUAGE sql STABLE AS $$ SELECT ARRAY['1','2']::text[]; $$;`);
  assert.equal(fingerprint(), afterObserve, 'substituir a função preserva os grants');
  psql(request({ 'x-forja-sync-protocol': '2' }, insert('goals', ' ON CONFLICT DO NOTHING')));
  result = psql(request({ 'x-forja-sync-protocol': '3' }, insert('goals', ' ON CONFLICT DO NOTHING')), { expectError: true });
  assert.match(result.stderr, refused());

  /* 6. Rollback. */
  apply('00-remover.sql');
  assert.equal(triggerCount(), '0');
  for (const name of FUNCTIONS)
    assert.equal(scalar(`SELECT to_regprocedure('public.${name}') IS NULL;`), 't');
  psql(request({ authorization: 'Bearer token' }, insert('goals', ' ON CONFLICT DO NOTHING')));
  // Remove só o que este teste criou (sem CASCADE).
  psql(created.tables.map((table) => `DROP TABLE public.${table};`).join('\n'));
  created.tables = [];

  /* 7. Regressão da própria limpeza: com uma tabela e uma view preexistentes,
        o teste aborta na pré-checagem e não apaga nada. */
  psql(`BEGIN;
    CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, data jsonb NOT NULL, display_name text);
    INSERT INTO public.profiles VALUES ('${UID}', '{"format":1}'::jsonb, 'preexistente');
    CREATE VIEW public.${REGRESSION_VIEW} AS SELECT user_id, display_name FROM public.profiles;
    CREATE TABLE public.${REGRESSION_TABLE} (id integer);
    COMMIT;`);
  created.regression = true;
  const childUri = uri || `postgresql:///postgres?host=${encodeURIComponent(cluster.dir)}&user=${owner}`;
  const child = (allow, extra = {}) =>
    run(process.execPath, [fileURLToPath(import.meta.url)], {
      encoding: 'utf8',
      timeout: 120000,
      env: {
        ...process.env,
        FORJA_TEST_PG_URI: childUri,
        FORJA_TEST_PG_URI_ALLOW: allow,
        FORJA_TEST_PG_STRICT: '1',
        FORJA_TEST_PG_FAIL_AFTER: '',
        ...extra,
      },
    });
  // Sem opt-in, o banco informado não é tocado.
  result = child('');
  assert.equal(result.status, 2, 'sem opt-in o teste não usa FORJA_TEST_PG_URI:\n' + result.stdout + result.stderr);
  assert.match(result.stderr, /FORJA_TEST_PG_URI_ALLOW/);
  assert.equal(scalar(`SELECT to_regclass('public.profiles') IS NOT NULL;`), 't');
  // Com opt-in, a pré-checagem aborta e nada é apagado.
  result = child('1');
  assert.equal(result.status, 1, 'com objetos preexistentes o teste aborta:\n' + result.stdout + result.stderr);
  const expectedAbort = `ABORTADO: objetos preexistentes (public.profiles, public.${REGRESSION_VIEW}, public.${REGRESSION_TABLE})`;
  assert.ok(result.stderr.includes(expectedAbort), 'a pré-checagem lista os objetos preexistentes:\n' + result.stderr);
  assert.equal(scalar(`SELECT count(*) FROM public.profiles;`), '1', 'a tabela preexistente continua com a linha');
  assert.equal(scalar(`SELECT display_name FROM public.${REGRESSION_VIEW};`), 'preexistente', 'a view preexistente continua legível');
  assert.equal(scalar(`SELECT to_regclass('public.${REGRESSION_TABLE}') IS NOT NULL;`), 't');
  assert.equal(triggerCount(), '0', 'nenhum trigger foi criado');
  for (const name of FUNCTIONS)
    assert.equal(scalar(`SELECT to_regprocedure('public.${name}') IS NULL;`), 't', 'nenhuma função foi criada');
  for (const table of TABLES.filter((name) => name !== 'profiles'))
    assert.equal(scalar(`SELECT to_regclass('public.${table}') IS NULL;`), 't', 'nada mais foi criado: ' + table);
  psql(`DROP VIEW public.${REGRESSION_VIEW}; DROP TABLE public.profiles; DROP TABLE public.${REGRESSION_TABLE};`);
  created.regression = false;

  /* 8. Regressão do caminho de falha: com o teste falhando logo depois de
        criar as funções, a limpeza remove só o que a execução criou — tabelas,
        funções e papéis, sem CASCADE — e não toca no que já existia. */
  // Para o processo que falha ser quem cria e remove os papéis, o pai remove
  // antes os que criou (tabelas e funções já saíram no rollback). Papéis que já
  // existiam no banco informado não são alterados: nesse caso a remoção de
  // papéis não é exercitada.
  const droppedRoles = created.roles.slice();
  if (droppedRoles.length) {
    psql(
      droppedRoles.map((role) => `REVOKE ALL ON SCHEMA public FROM ${role};`).join('\n') +
        '\n' +
        droppedRoles.map((role) => `DROP ROLE IF EXISTS ${role};`).join('\n'),
    );
    created.roles = [];
  }
  const beforeFailure = fingerprint();
  const rolesBefore = scalar(`SELECT count(*) FROM pg_roles WHERE rolname IN (${ROLES.map((role) => `'${role}'`).join(', ')});`);
  assert.equal(
    rolesBefore,
    String(ROLES.length - droppedRoles.length),
    'antes do processo que falha só restam os papéis que já existiam no banco',
  );
  result = child('1', { FORJA_TEST_PG_FAIL_AFTER: 'observacao' });
  assert.equal(result.status, 1, 'a falha induzida sai com 1:\n' + result.stdout + result.stderr);
  assert.match(result.stderr, /falha induzida após 01-observacao\.sql/);
  assert.doesNotMatch(result.stderr, /a limpeza não concluiu/, 'a limpeza do caminho de falha concluiu');
  for (const table of TABLES)
    assert.equal(scalar(`SELECT to_regclass('public.${table}') IS NULL;`), 't', 'tabela removida: ' + table);
  for (const name of FUNCTIONS)
    assert.equal(scalar(`SELECT to_regprocedure('public.${name}') IS NULL;`), 't', 'função removida: ' + name);
  assert.equal(triggerCount(), '0', 'nenhum trigger sobrou');
  for (const role of droppedRoles)
    assert.equal(
      scalar(`SELECT count(*) FROM pg_roles WHERE rolname = '${role}';`),
      '0',
      'papel criado no caminho de falha foi removido: ' + role,
    );
  assert.equal(
    scalar(`SELECT count(*) FROM pg_roles WHERE rolname IN (${ROLES.map((role) => `'${role}'`).join(', ')});`),
    rolesBefore,
    'os papéis voltam ao estado anterior (os que a execução criou saem; os preexistentes ficam)',
  );
  assert.equal(fingerprint(), beforeFailure, 'nenhum privilégio sobrou da execução que falhou');

  /* 9. Regressão da pré-checagem da sentinela do caminho de falha: com
        forja_revisao_falha já existindo, o teste aborta antes de qualquer DDL
        e não apaga nada. */
  psql(`BEGIN;
    CREATE TABLE public.${FAILURE_SENTINEL} (id integer);
    INSERT INTO public.${FAILURE_SENTINEL} VALUES (1);
    COMMIT;`);
  created.failureSentinel = true;
  result = child('1');
  assert.equal(result.status, 1, 'com a sentinela preexistente o teste aborta:\n' + result.stdout + result.stderr);
  const expectedSentinelAbort = `ABORTADO: objetos preexistentes (public.${FAILURE_SENTINEL})`;
  assert.ok(result.stderr.includes(expectedSentinelAbort), 'a pré-checagem lista a sentinela preexistente:\n' + result.stderr);
  assert.equal(scalar(`SELECT count(*) FROM public.${FAILURE_SENTINEL};`), '1', 'a sentinela preexistente continua com a linha');
  assert.equal(triggerCount(), '0', 'nenhum trigger foi criado');
  for (const name of FUNCTIONS)
    assert.equal(scalar(`SELECT to_regprocedure('public.${name}') IS NULL;`), 't', 'nenhuma função foi criada');
  for (const table of TABLES)
    assert.equal(scalar(`SELECT to_regclass('public.${table}') IS NULL;`), 't', 'nada mais foi criado: ' + table);
  assert.equal(
    scalar(`SELECT count(*) FROM pg_roles WHERE rolname IN (${ROLES.map((role) => `'${role}'`).join(', ')});`),
    rolesBefore,
    'nenhum papel foi criado',
  );
  psql(`DROP TABLE public.${FAILURE_SENTINEL};`);
  created.failureSentinel = false;

  console.log(
    'SQL do protocolo (PostgreSQL isolado): privilégios mínimos, observação sem identificador de conta, ' +
      'enforcement nas tabelas do cliente, marcador FJ001, independência de data.format, bypass sem PostgREST, ' +
      'papéis não donos, rollback, regressões de objetos preexistentes e limpeza do caminho de falha OK.',
  );
}

function main() {
  if (uri && !allowUri) {
    console.error(
      'FALHOU: FORJA_TEST_PG_URI definido sem FORJA_TEST_PG_URI_ALLOW=1. O teste cria e remove as próprias ' +
        'tabelas no banco informado; o opt-in é obrigatório. Nada foi executado.',
    );
    return 2;
  }
  if (!uri && !bin) {
    const reason =
      'sem PostgreSQL isolado (defina FORJA_TEST_PG_BIN, ou FORJA_TEST_PG_URI com FORJA_TEST_PG_URI_ALLOW=1). ' +
      'O SQL do protocolo não foi validado nesta execução.';
    if (strict) {
      console.error('FALHOU (modo estrito): ' + reason);
      return 2;
    }
    console.log('PENDENTE (não é aprovação): ' + reason);
    return 0;
  }
  try {
    if (uri) connection = [uri];
    else {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forja-sync-protocol-'));
      const data = path.join(dir, 'data');
      const init = run(tool('initdb'), ['-D', data, '-U', 'forja_test', '--auth=trust', '-E', 'UTF8', '--locale=C']);
      if (init.status !== 0) throw new Error('initdb falhou:\n' + init.stderr);
      const start = run(tool('pg_ctl'), ['-D', data, '-l', path.join(dir, 'log'), '-o', `-k ${dir} -h '' -F`, '-w', 'start']);
      if (start.status !== 0) throw new Error('pg_ctl start falhou:\n' + start.stderr + start.stdout);
      cluster = { dir, data };
      connection = ['-h', dir, '-U', 'forja_test', '-d', 'postgres'];
    }
    scalar('SELECT 1;');
  } catch (error) {
    stopCluster();
    console.error('FALHOU: PostgreSQL isolado indisponível: ' + error.message);
    return 2;
  }
  let code = 0;
  try {
    check();
  } catch (error) {
    code = 1;
    console.error('FALHOU: ' + (error && error.message ? error.message : String(error)));
    if (!error?.aborted && error?.stack) console.error(error.stack.split('\n').slice(1, 4).join('\n'));
  } finally {
    // Só remove o que este teste criou. Nunca usa CASCADE e nunca toca em
    // objetos que já existiam: a pré-checagem aborta antes de qualquer DDL.
    if (uri) {
      try {
        const drops = [
          ...(created.regression
            ? [
                `DROP VIEW IF EXISTS public.${REGRESSION_VIEW};`,
                'DROP TABLE IF EXISTS public.profiles;',
                `DROP TABLE IF EXISTS public.${REGRESSION_TABLE};`,
              ]
            : []),
          ...(created.failureSentinel ? [`DROP TABLE IF EXISTS public.${FAILURE_SENTINEL};`] : []),
          // Tabelas antes das funções: os triggers das tabelas dependem da
          // função de trigger e saem junto com elas.
          ...created.tables.map((table) => `DROP TABLE IF EXISTS public.${table};`),
          ...created.functions.map((name) => `DROP FUNCTION IF EXISTS public.${name};`),
        ];
        if (drops.length) psql(drops.join('\n'));
        if (created.roles.length) {
          psql(
            created.roles.map((role) => `REVOKE ALL ON SCHEMA public FROM ${role};`).join('\n') +
              '\n' +
              created.roles.map((role) => `DROP ROLE IF EXISTS ${role};`).join('\n'),
          );
        }
      } catch (error) {
        code = code || 1;
        console.error('FALHOU: a limpeza não concluiu (objetos do teste podem ter ficado no banco): ' + error.message);
      }
    }
    stopCluster();
  }
  return code;
}

process.exitCode = main();
