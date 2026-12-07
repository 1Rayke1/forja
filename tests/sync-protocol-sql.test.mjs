/* SQL do protocolo de sincronização em PostgreSQL ISOLADO (nunca no Supabase real).
   Aplica 01-observacao.sql, 02-enforcement.sql e 00-remover.sql em um banco
   descartável, com oito tabelas de contrato equivalente ao do aplicativo, e
   confere: observação, enforcement, marcador FJ001, independence de
   data.format, bypass de sessão sem PostgREST, papel não dono e rollback.

   Uso (um dos dois):
     FORJA_TEST_PG_BIN=/usr/lib/postgresql/16/bin npm run test:cloud:protocol:sql
     FORJA_TEST_PG_URI=postgresql://...   npm run test:cloud:protocol:sql
   Sem nenhum dos dois, o teste marca a validação como PENDENTE e sai com 0. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sqlDir = path.resolve(here, '../supabase/protocolo-sincronizacao');
const bin = process.env.FORJA_TEST_PG_BIN || '';
const uri = process.env.FORJA_TEST_PG_URI || '';
const TABLES = [
  'profiles',
  'user_settings',
  'user_preferences',
  'goals',
  'routines',
  'activity_history',
  'progress_entries',
  'user_data_imports',
];
const UID = '11111111-1111-4111-8111-111111111111';

if (!uri && !bin) {
  console.log(
    'PENDENTE: sem PostgreSQL isolado (defina FORJA_TEST_PG_BIN ou FORJA_TEST_PG_URI). ' +
      'O SQL do protocolo não foi validado nesta execução.',
  );
  process.exit(0);
}

const tool = (name) => (bin ? path.join(bin, name) : name);
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
};
let cluster = null;
let connection;
let createdRole = false;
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
const insert = (table, extra = '') =>
  `INSERT INTO public.${table} (user_id, ${table === 'user_data_imports' ? 'checksum, format_version, raw_by_key' : table === 'profiles' || table === 'user_settings' || table === 'user_preferences' ? 'data' : 'id, data'}) VALUES ('${UID}', ${table === 'user_data_imports' ? "'abc', 1, '{}'::jsonb" : table === 'profiles' || table === 'user_settings' || table === 'user_preferences' ? `'{"format":1,"rev":"r1","payload":{}}'::jsonb` : `'x', '{"format":1,"rev":"r1","payload":{}}'::jsonb`})${extra};`;
const accepted = { 'x-forja-sync-protocol': '1', authorization: 'Bearer token' };
const refused = () => /ERROR:\s+FJ001: FORJA_SYNC_PROTOCOL_INCOMPATIBLE/;
const triggerCount = () =>
  scalar(
    `SELECT count(*) FROM pg_trigger WHERE tgname = 'forja_sync_protocol_guard' AND NOT tgisinternal;`,
  );

try {
  /* Banco descartável: as oito tabelas não podem existir antes do teste. */
  for (const table of TABLES)
    assert.equal(scalar(`SELECT to_regclass('public.${table}') IS NULL;`), 't', 'tabela já existe: ' + table);
  createdRole = scalar(`SELECT count(*) FROM pg_roles WHERE rolname = 'authenticated';`) === '0';
  if (createdRole) psql(`CREATE ROLE authenticated NOLOGIN;`);

  psql(`
    CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, data jsonb NOT NULL, display_name text, updated_at timestamptz);
    CREATE TABLE public.user_settings (user_id uuid PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz);
    CREATE TABLE public.user_preferences (user_id uuid PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz);
    CREATE TABLE public.goals (user_id uuid NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at timestamptz, PRIMARY KEY (user_id, id));
    CREATE TABLE public.routines (user_id uuid NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at timestamptz, PRIMARY KEY (user_id, id));
    CREATE TABLE public.activity_history (user_id uuid NOT NULL, id text NOT NULL, data jsonb NOT NULL, occurred_at timestamptz, PRIMARY KEY (user_id, id));
    CREATE TABLE public.progress_entries (user_id uuid NOT NULL, id text NOT NULL, data jsonb NOT NULL, occurred_at timestamptz, PRIMARY KEY (user_id, id));
    CREATE TABLE public.user_data_imports (user_id uuid NOT NULL, checksum text NOT NULL, format_version integer NOT NULL, raw_by_key jsonb NOT NULL, created_at timestamptz DEFAULT now(), PRIMARY KEY (user_id, checksum));
    GRANT USAGE ON SCHEMA public TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
  `);

  /* Etapa 1: observação. */
  apply('01-observacao.sql');
  assert.equal(triggerCount(), '8');
  assert.equal(scalar(`SELECT public.forja_sync_protocol_mode();`), 'observe');
  assert.equal(scalar(`SELECT public.forja_sync_protocol_accepted()::text;`), '{1}');
  let result = psql(request({ authorization: 'Bearer token' }, insert('goals')));
  assert.match(result.stderr, /WARNING:\s+(?:[0-9A-Z]{5}: )?forja_sync_protocol_incompatible: tabela=goals operacao=INSERT recebido=<ausente> aceitos=\{1\} conta=/);
  assert.equal(scalar(`SELECT count(*) FROM public.goals;`), '1', 'em observação nada é bloqueado');
  psql(request(accepted, insert('goals', " ON CONFLICT DO NOTHING")));
  result = psql(request(accepted, `UPDATE public.goals SET data = '{"format":1,"rev":"r2","payload":{}}'::jsonb;`));
  assert.doesNotMatch(result.stderr, /forja_sync_protocol_incompatible/);

  /* Etapa 2: enforcement. */
  apply('02-enforcement.sql');
  assert.equal(scalar(`SELECT public.forja_sync_protocol_mode();`), 'enforce');
  assert.equal(triggerCount(), '8');
  result = psql(request({ authorization: 'Bearer token' }, insert('goals', " ON CONFLICT DO NOTHING")), { expectError: true });
  assert.match(result.stderr, refused());
  assert.match(result.stderr, /DETAIL:.*"table" : "goals".*"received" : null.*"accepted" : \["1"\]/);
  assert.match(result.stderr, /HINT:\s+Atualize o aplicativo/);
  assert.equal(scalar(`SELECT count(*) FROM public.goals;`), '1', 'escrita recusada não grava');

  // SQLSTATE exato, conferido por captura dentro de uma transação.
  result = psql(
    request(
      { authorization: 'Bearer token' },
      `DO $$ BEGIN
         INSERT INTO public.goals (user_id, id, data) VALUES ('${UID}', 'y', '{"format":1,"rev":"r1","payload":{}}'::jsonb);
         RAISE EXCEPTION 'não deveria chegar aqui';
       EXCEPTION WHEN SQLSTATE 'FJ001' THEN RAISE NOTICE 'sqlstate=FJ001 mensagem=%', SQLERRM;
       END $$;`,
    ),
  );
  assert.match(result.stderr, /NOTICE:\s+(?:[0-9A-Z]{5}: )?sqlstate=FJ001 mensagem=FORJA_SYNC_PROTOCOL_INCOMPATIBLE/);

  for (const value of ['2', '01', '', '1,2', 'um']) {
    result = psql(request({ 'x-forja-sync-protocol': value }, insert('goals', " ON CONFLICT DO NOTHING")), { expectError: true });
    assert.match(result.stderr, refused(), 'valor recusado: ' + JSON.stringify(value));
  }

  // O gate não olha o conteúdo: data.format 1 sem cabeçalho é recusado e
  // data.format 2 com cabeçalho é aceito.
  result = psql(
    request({ authorization: 'Bearer token' }, `INSERT INTO public.goals (user_id, id, data) VALUES ('${UID}', 'z', '{"format":1,"rev":"r1","payload":{}}'::jsonb);`),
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

  // As oito tabelas: sem cabeçalho recusa, com cabeçalho aceita.
  for (const table of TABLES) {
    // BEFORE ROW dispara antes da checagem de unicidade: o INSERT em conflito
    // ainda é recusado quando falta o cabeçalho.
    result = psql(request({ authorization: 'Bearer token' }, insert(table, ' ON CONFLICT DO NOTHING')), { expectError: true });
    assert.match(result.stderr, refused(), 'recusa em ' + table);
    assert.match(result.stderr, new RegExp('"table" : "' + table + '"'));
    psql(request(accepted, insert(table, ' ON CONFLICT DO NOTHING')));
    assert.equal(scalar(`SELECT count(*) FROM public.${table};`), '1', 'aceita em ' + table);
  }

  // Papel não dono (como authenticated no Supabase).
  psql(request(accepted, insert('goals', " ON CONFLICT DO NOTHING"), 'authenticated'));
  result = psql(request({ authorization: 'Bearer token' }, insert('goals', " ON CONFLICT DO NOTHING"), 'authenticated'), { expectError: true });
  assert.match(result.stderr, refused());

  // Sessão sem PostgREST (SQL Editor, psql): o gate não se aplica.
  result = psql(request(null, insert('goals', " ON CONFLICT DO NOTHING")));
  assert.doesNotMatch(result.stderr, /FJ001/);

  // Ampliar o conjunto aceito mantém a versão anterior e recusa as demais.
  psql(`CREATE OR REPLACE FUNCTION public.forja_sync_protocol_accepted() RETURNS text[] LANGUAGE sql STABLE AS $$ SELECT ARRAY['1','2']::text[]; $$;`);
  psql(request({ 'x-forja-sync-protocol': '2' }, insert('goals', " ON CONFLICT DO NOTHING")));
  result = psql(request({ 'x-forja-sync-protocol': '3' }, insert('goals', " ON CONFLICT DO NOTHING")), { expectError: true });
  assert.match(result.stderr, refused());

  /* Rollback. */
  apply('00-remover.sql');
  assert.equal(triggerCount(), '0');
  for (const name of ['forja_sync_protocol_guard()', 'forja_sync_protocol_mode()', 'forja_sync_protocol_accepted()'])
    assert.equal(scalar(`SELECT to_regprocedure('public.${name}') IS NULL;`), 't');
  psql(request({ authorization: 'Bearer token' }, insert('goals', " ON CONFLICT DO NOTHING")));

  console.log(
    'SQL do protocolo (PostgreSQL isolado): observação, enforcement nas oito tabelas, marcador FJ001, ' +
      'independência de data.format, bypass sem PostgREST, papel não dono e rollback OK.',
  );
} finally {
  if (uri) {
    // Banco fornecido: devolve o public ao estado anterior ao teste.
    psql(
      TABLES.map((table) => `DROP TABLE IF EXISTS public.${table} CASCADE;`).join('\n') +
        (createdRole ? '\nREVOKE ALL ON SCHEMA public FROM authenticated;\nDROP ROLE IF EXISTS authenticated;' : ''),
    );
  }
  if (cluster) {
    run(tool('pg_ctl'), ['-D', cluster.data, '-m', 'fast', '-w', 'stop']);
    fs.rmSync(cluster.dir, { recursive: true, force: true });
  }
}
