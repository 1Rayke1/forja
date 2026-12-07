/* Protocolo de sincronização "1": cliente compatível, cliente antigo, aba
   antiga, recusa de protocolo, cópia inicial e preservação dos dados.
   SDK real em jsdom; Auth/PostgREST simulados. Nenhuma conexão com o Supabase
   real e nenhuma execução de SQL. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot, bootWithStorage, closeAllApps, makeRoutine, snapshotStorage } from './helpers/harness.mjs';
import {
  AuthFixture,
  USERS,
  PROFILE,
  AUTH_URL,
  COPY_KEY,
  SYNC_PROTOCOL_HEADER,
  SYNC_TABLES,
  SYNC_PROTOCOL_TABLES,
  TestLocks,
} from './helpers/auth-fixture.mjs';
import { legacyRoot, LEGACY_FILES } from './helpers/legacy-client.mjs';
import { createSharedStorage } from './helpers/shared-storage.mjs';

const f = new AuthFixture();
const PAGE = 'onboarding/index.html';
const EXTRA = Object.freeze({
  D: '44444444-4444-4444-8444-444444444444',
  E: '55555555-5555-4555-8555-555555555555',
  G: '66666666-6666-4666-8666-666666666666',
  H: '77777777-7777-4777-8777-777777777777',
  I: '88888888-8888-4888-8888-888888888888',
});
const device = async (local = {}, opts = {}) => {
  const app = await boot(local, PAGE, { fixture: f, noProfile: true, ...opts });
  await app.F.ready;
  return app;
};
const flush = async (app) => assert.equal(await app.F.cloud.flush(), true);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, label, timeout = 4000) => {
  const limit = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > limit) throw new Error('tempo esgotado: ' + label);
    await wait(20);
  }
};
const isWrite = (request) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method);
const tableOf = (request) => new URL(request.url).pathname.split('/')[3];
const rowsOf = (table, uid) =>
  [...f.rows].filter(([key, row]) => JSON.parse(key)[0] === table && row.user_id === uid).map(([, row]) => row);
const journalOf = (app, uid) => JSON.parse(app.w.localStorage.getItem(COPY_KEY(uid)));

try {
  /* 1. Constantes, reconhecimento do marcador e fixture do cliente antigo. */
  const first = await device();
  const K = first.F.KEYS;
  assert.equal(first.F.SYNC_PROTOCOL, 1);
  assert.equal(first.F.SYNC_PROTOCOL_HEADER, SYNC_PROTOCOL_HEADER);
  assert.equal(first.F.syncProtocolIncompatible({ code: 'FJ001', message: 'qualquer' }), true);
  assert.equal(first.F.syncProtocolIncompatible({ code: 'P0001', message: 'FORJA_SYNC_PROTOCOL_INCOMPATIBLE' }), true);
  assert.equal(first.F.syncProtocolIncompatible({ details: 'FORJA_SYNC_PROTOCOL_INCOMPATIBLE' }), true);
  assert.equal(first.F.syncProtocolIncompatible({ hint: 'FORJA_SYNC_PROTOCOL_INCOMPATIBLE' }), true);
  assert.equal(first.F.syncProtocolIncompatible({ code: '42501', message: 'RLS' }), false);
  assert.equal(first.F.syncProtocolIncompatible(new Error('rede')), false);
  assert.equal(first.F.syncProtocolIncompatible(null), false);
  for (const relative of LEGACY_FILES) {
    const legacy = readFileSync(new URL('./fixtures/legacy-client/' + relative, import.meta.url), 'utf8');
    assert.ok(!/SYNC_PROTOCOL|syncProtocol/.test(legacy), 'cliente antigo não conhece o protocolo: ' + relative);
  }
  assert.match(readFileSync(new URL('../assets/js/forja-core.js', import.meta.url), 'utf8'), /SYNC_PROTOCOL/);
  closeAllApps();

  /* 2. Cliente compatível em enforcement: escreve nas sete tabelas com o
        cabeçalho, lê sem ele, e nada é recusado. */
  f.protocol.mode = 'enforce';
  const compatible = await device();
  const started = f.requests.length;
  compatible.set(K.profile, PROFILE);
  compatible.set(K.routines, {
    weights: [makeRoutine('weights', 'Protocolo', [{ name: 'Remada' }], 'p1')],
    calisthenics: [],
  });
  compatible.set(K.history, [
    {
      id: 'h1',
      modality: 'weights',
      date: '2026-12-01',
      completedSets: 2,
      totals: { volumeKg: 30 },
      exercises: [{ id: 'ex1' }],
    },
  ]);
  compatible.set(K.goals, { weeklySessions: 3 });
  compatible.set(K.preferences, { sound: true });
  compatible.set(K.appearance, { contrast: true });
  await flush(compatible);
  assert.equal(compatible.F.cloud.status, 'synced');
  const batch = f.requests.slice(started);
  const writes = batch.filter(isWrite);
  assert.ok(writes.length >= 7);
  for (const request of writes) assert.equal(request.headers[SYNC_PROTOCOL_HEADER], '1');
  for (const request of batch.filter((r) => !isWrite(r)))
    assert.equal(request.headers[SYNC_PROTOCOL_HEADER], undefined, 'leituras e Auth seguem sem o cabeçalho');
  // Sete tabelas aqui; a oitava (user_data_imports) é exercitada na cópia inicial.
  assert.deepEqual([...new Set(writes.map(tableOf))].sort(), [...SYNC_TABLES].sort());
  assert.equal(SYNC_PROTOCOL_TABLES.length, 8);
  assert.deepEqual(f.protocol.rejected, []);
  // O protocolo é independente do formato do conteúdo das linhas.
  for (const [, row] of f.rows) assert.equal(row.data.format, 1);
  assert.equal(compatible.$('[data-sync-protocol]').hidden, true);
  assert.equal(compatible.$('[data-sync-retry]').hidden, true);
  closeAllApps();

  /* 3. Recusa de protocolo: instrução clara, estado travado até recarregar,
        e preservação de dados locais, fila, journal, cache e exportação. */
  const refused = await device({}, { uid: USERS.B });
  refused.set(K.profile, { ...PROFILE, nomeExibicao: 'Recusado' });
  refused.set(K.goals, { weeklySessions: 2 });
  f.protocol.supported = ['2'];
  assert.equal(await refused.F.cloud.flush(), false);
  assert.equal(refused.F.cloud.status, 'protocol');
  assert.match(refused.$('[data-sync-status]').textContent, /incompatível/);
  assert.match(refused.$('[data-sync-status]').textContent, /Recarregue a página/);
  const notice = refused.$('[data-sync-protocol]');
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /protocolo de sincronização/);
  assert.match(notice.textContent, /nada foi apagado/);
  assert.ok(notice.querySelector('[data-sync-protocol-reload]'));
  assert.ok(notice.querySelector('a[href*="configuracoes/index.html#privacidade"]'));
  assert.equal(refused.$('[data-sync-retry]').hidden, true, 'repetir não resolve protocolo');
  // Uma única tentativa: a explícita, recusada na primeira linha. O estado fica
  // travado: o debounce local, as edições seguintes e as chamadas diretas a
  // flush() não enviam de novo — não importa quando o debounce dispararia.
  const afterRefusal = f.requests.length;
  refused.set(K.preferences, { sound: false });
  assert.equal(await refused.F.cloud.flush(), false);
  assert.equal(await refused.F.cloud.flush(), false);
  await wait(500); // maior que o debounce local (200 ms)
  assert.deepEqual(
    f.protocol.rejected.map((entry) => [entry.table, entry.received]),
    [['profiles', '1']],
  );
  assert.equal(f.requests.slice(afterRefusal).filter(isWrite).length, 0, 'nenhuma escrita depois da recusa');
  assert.equal(refused.F.cloud.status, 'protocol');
  assert.equal(notice.hidden, false, 'o aviso continua visível depois de novas edições');
  const settled = snapshotStorage(refused.w.localStorage);
  const attempts = f.requests.length;
  await wait(1500); // maior que o recuo inicial de um erro comum (1000 ms)
  assert.equal(refused.F.cloud.status, 'protocol');
  assert.equal(
    f.requests.slice(attempts).filter(isWrite).length,
    0,
    'recusa de protocolo não agenda nova tentativa',
  );
  // Nada muda no navegador entre duas recusas: dados, base, journal e cache.
  assert.deepEqual(snapshotStorage(refused.w.localStorage), settled);
  assert.ok(settled['forja-auth-sync-v1:' + USERS.B + ':base']);
  assert.ok(settled['forja-auth-sync-v1:' + USERS.B + ':flight'], 'marcador de envio em andamento preservado');
  assert.equal(journalOf(refused, USERS.B).phase, 'confirmed');
  assert.deepEqual(refused.data(K.profile), { ...PROFILE, nomeExibicao: 'Recusado' });
  assert.deepEqual(refused.data(K.goals), { weeklySessions: 2 });
  assert.deepEqual(refused.data(K.preferences), { sound: false });
  assert.equal(rowsOf('profiles', USERS.B).length, 0);
  assert.equal(rowsOf('goals', USERS.B).length, 0);
  // A exportação continua disponível com a sincronização bloqueada.
  assert.equal(refused.F.exportBackup(), true);
  assert.equal(refused.downloads.length, 1);
  assert.match(refused.downloads[0].download, /^forja-backup-.*\.json$/);
  // O link "Recarregar agora" é o caminho de recuperação: o clique passa pelo
  // handler da interface, que cancela a navegação padrão e pede o recarregamento.
  f.protocol.code = 'P0001';
  const page = refused.w;
  const errors = refused.errors.length;
  const click = new page.MouseEvent('click', { bubbles: true, cancelable: true });
  refused.$('[data-sync-protocol-reload]').dispatchEvent(click);
  assert.equal(click.defaultPrevented, true, 'o handler da interface tratou o clique');
  assert.ok(
    refused.errors.slice(errors).some((message) => /jsdomError: Not implemented: navigation/.test(message)),
    'o handler pediu location.reload()',
  );
  // Recarregar é o que destrava (jsdom não recarrega sozinho; o e2e faz isso
  // pelo link no Chromium). A nova página tenta de novo, e o marcador é
  // reconhecido quando o servidor o devolve só na mensagem.
  await refused.reload();
  await refused.F.ready;
  await waitFor(() => refused.F.cloud.status === 'protocol', 'a nova página reconhece o marcador na mensagem');
  assert.equal(f.protocol.rejected.length, 2);
  assert.equal(refused.$('[data-sync-protocol]').hidden, false);
  assert.deepEqual(refused.data(K.goals), { weeklySessions: 2 });
  // Quando o servidor volta a aceitar o protocolo, a fila retoma sem perdas.
  f.protocol.code = 'FJ001';
  f.protocol.supported = ['1'];
  await refused.reload();
  await refused.F.ready;
  await flush(refused);
  assert.equal(refused.F.cloud.status, 'synced');
  assert.equal(refused.$('[data-sync-protocol]').hidden, true);
  assert.equal(rowsOf('profiles', USERS.B)[0].display_name, 'Recusado');
  assert.deepEqual(rowsOf('goals', USERS.B)[0].data.payload, { weeklySessions: 2 });
  assert.deepEqual(rowsOf('user_preferences', USERS.B)[0].data.payload, { [K.preferences]: { sound: false } });
  closeAllApps();

  /* 4. Cliente antigo de verdade (código da base) em enforcement: lê, grava
        localmente, recebe a recusa sem conhecê-la e preserva tudo. */
  const old = await device({}, { uid: USERS.C, root: legacyRoot });
  assert.equal(old.F.SYNC_PROTOCOL, undefined);
  const oldStarted = f.requests.length;
  old.set(K.profile, { ...PROFILE, nomeExibicao: 'Cliente antigo' });
  assert.equal(await old.F.cloud.flush(), false);
  assert.equal(old.F.cloud.status, 'error');
  assert.equal(old.$('[data-sync-status]').textContent, 'Não sincronizado. Os dados locais foram preservados.');
  assert.equal(old.$('[data-sync-protocol]').hidden, true, 'o código antigo nunca exibe o aviso de protocolo');
  const oldWrites = f.requests.slice(oldStarted).filter(isWrite);
  assert.equal(oldWrites.length, 1);
  assert.equal(oldWrites[0].headers[SYNC_PROTOCOL_HEADER], undefined);
  assert.equal(f.protocol.rejected.at(-1).received, null);
  assert.deepEqual(old.data(K.profile), { ...PROFILE, nomeExibicao: 'Cliente antigo' });
  assert.equal(rowsOf('profiles', USERS.C).length, 0);
  // Um cliente compatível com o mesmo armazenamento escoa a fila do antigo.
  const fresh = await bootWithStorage(old.w, PAGE, { fixture: f, noProfile: true, uid: USERS.C });
  await fresh.F.ready;
  await flush(fresh);
  assert.equal(fresh.F.cloud.status, 'synced');
  assert.equal(rowsOf('profiles', USERS.C)[0].display_name, 'Cliente antigo');
  // A aba antiga converge na tentativa seguinte, sem reenviar nada.
  assert.equal(await old.F.cloud.flush(), true);
  assert.equal(old.F.cloud.status, 'synced');
  closeAllApps();

  /* 5. Aba antiga e aba compatível abertas ao mesmo tempo, com o mesmo
        armazenamento e as mesmas Web Locks. */
  const shared = { local: createSharedStorage(), session: createSharedStorage(), locks: new TestLocks() };
  for (const [key, value] of Object.entries(f.seed(USERS.A, {}))) shared.local.setItem(key, value);
  const tab = await boot({}, PAGE, { fixture: f, noProfile: true, shared });
  await tab.F.ready;
  await flush(tab);
  const stale = await boot({}, PAGE, { fixture: f, noProfile: true, shared, root: legacyRoot });
  await stale.F.ready;
  let release;
  const held = shared.locks.request('forja:sync:' + USERS.A, () => new Promise((resolve) => (release = resolve)));
  stale.set(K.profile, { ...PROFILE, nomeExibicao: 'Aba antiga' });
  const slot = Object.keys(shared.local).find((key) =>
    key.startsWith('forja-auth-sync-v1:' + USERS.A + ':edit:'),
  );
  assert.ok(slot, 'a aba antiga registrou sua intenção na fila');
  // O navegador avisa a outra aba; o lock acima garante a ordem dos workers.
  tab.w.dispatchEvent(new tab.w.StorageEvent('storage', { key: slot, newValue: shared.local.getItem(slot) }));
  const staleFlush = stale.F.cloud.flush();
  await wait(50); // a aba compatível já agendou o próprio flush atrás do lock
  release();
  await held;
  assert.equal(await staleFlush, false, 'a escrita direta da aba antiga é recusada');
  assert.equal(stale.F.cloud.status, 'error');
  assert.deepEqual(stale.data(K.profile), { ...PROFILE, nomeExibicao: 'Aba antiga' });
  await waitFor(() => tab.F.cloud.status === 'synced', 'aba compatível escoa a fila da aba antiga');
  assert.equal(rowsOf('profiles', USERS.A)[0].display_name, 'Aba antiga');
  assert.equal(shared.local.getItem(slot), null, 'a intenção foi consumida pela aba compatível');
  assert.deepEqual(JSON.parse(shared.local.getItem('forja-auth-data-v1:' + USERS.A + ':' + K.profile)), {
    ...PROFILE,
    nomeExibicao: 'Aba antiga',
  });
  await waitFor(() => stale.F.cloud.status === 'synced', 'aba antiga converge depois do envio');
  closeAllApps();

  /* 6. Cópia inicial: compatível envia com o cabeçalho; recusa de protocolo
        e cliente antigo preservam journal e originais. */
  const copyOk = await device({ 'forja-antigo-v1': '"preservado"' }, { uid: EXTRA.D, completed: false });
  await waitFor(() => copyOk.F.authData.copyStatus.state === 'confirmed', 'cópia inicial confirmada');
  const importPosts = f.requests.filter((r) => r.method === 'POST' && tableOf(r) === 'user_data_imports');
  assert.equal(importPosts.length, 1);
  assert.equal(importPosts[0].headers[SYNC_PROTOCOL_HEADER], '1');
  assert.equal(journalOf(copyOk, EXTRA.D).phase, 'confirmed');
  closeAllApps();

  f.protocol.supported = ['2'];
  const copyRefused = await device({ 'forja-antigo-v1': '"preservado"' }, { uid: EXTRA.E, completed: false });
  await waitFor(() => copyRefused.F.authData.copyStatus.state === 'error', 'cópia inicial recusada');
  const refusedCopy = copyRefused.F.authData.copyStatus;
  assert.match(refusedCopy.message, /protocolo de sincronização/);
  assert.match(refusedCopy.message, /Recarregue a página/);
  assert.equal(journalOf(copyRefused, EXTRA.E).phase, 'pending');
  assert.equal(copyRefused.data('forja-antigo-v1'), 'preservado');
  assert.equal(f.imports.size, 1, 'nenhuma cópia foi gravada no servidor');
  f.protocol.supported = ['1'];
  assert.equal(await copyRefused.F.authData.runInitialCopy(), true);
  assert.equal(journalOf(copyRefused, EXTRA.E).phase, 'confirmed');
  closeAllApps();

  const copyOld = await device({ 'forja-antigo-v1': '"preservado"' }, { uid: EXTRA.G, completed: false, root: legacyRoot });
  await waitFor(() => copyOld.F.authData.copyStatus.state === 'error', 'cópia inicial do cliente antigo recusada');
  assert.doesNotMatch(copyOld.F.authData.copyStatus.message, /protocolo/);
  assert.equal(journalOf(copyOld, EXTRA.G).phase, 'pending');
  assert.equal(copyOld.data('forja-antigo-v1'), 'preservado');
  const copyFresh = await bootWithStorage(copyOld.w, PAGE, { fixture: f, noProfile: true, uid: EXTRA.G });
  await copyFresh.F.ready;
  await waitFor(() => copyFresh.F.authData.copyStatus.state === 'confirmed', 'cliente compatível conclui a cópia');
  assert.equal(journalOf(copyFresh, EXTRA.G).phase, 'confirmed');
  closeAllApps();

  /* 7. O gate decide só pelo cabeçalho, como o trigger: não olha data.format
        e não é autenticação. */
  const session = f.issue(EXTRA.H);
  const call = (method, headers, body, query = '') =>
    f.handle(AUTH_URL + '/rest/v1/goals' + query, {
      method,
      headers: { authorization: 'Bearer ' + session.access_token, 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const row = (format) => ({ user_id: EXTRA.H, id: 'gate-1', data: { format, rev: 'r1', payload: { weekly: 1 } } });
  const protocol = { [SYNC_PROTOCOL_HEADER]: '1' };
  let response = await call('POST', {}, row(1));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'FJ001', 'data.format 1 não substitui o cabeçalho');
  // Cabeçalhos HTTP têm espaços das pontas removidos; o valor é comparado como texto.
  for (const value of ['', '01', '1,2', '2', 'um'])
    assert.equal((await call('POST', { [SYNC_PROTOCOL_HEADER]: value }, row(1))).status, 400, 'valor recusado: ' + value);
  assert.equal((await call('POST', protocol, row(2))).status, 201, 'o gate não inspeciona o conteúdo da linha');
  assert.equal((await call('PATCH', {}, { data: row(1).data }, '?user_id=eq.' + EXTRA.H + '&id=eq.gate-1')).status, 400);
  assert.equal(
    (await call('PATCH', protocol, { data: row(1).data }, '?user_id=eq.' + EXTRA.H + '&id=eq.gate-1')).status,
    200,
  );
  assert.equal(
    (await call('DELETE', {}, undefined, '?user_id=eq.' + EXTRA.H + '&id=eq.nao-existe')).status,
    200,
    'sem linha afetada o trigger por linha não dispara',
  );
  response = await call('DELETE', {}, undefined, '?user_id=eq.' + EXTRA.H + '&id=eq.gate-1');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, 'FORJA_SYNC_PROTOCOL_INCOMPATIBLE');
  assert.equal((await call('DELETE', protocol, undefined, '?user_id=eq.' + EXTRA.H + '&id=eq.gate-1')).status, 200);

  /* 8. Modo observação: o servidor registra a escrita incompatível e aceita. */
  f.protocol.mode = 'observe';
  const observed = await device({}, { uid: EXTRA.H, root: legacyRoot });
  observed.set(K.goals, { weeklySessions: 5 });
  await flush(observed);
  assert.deepEqual(rowsOf('goals', EXTRA.H).map((r) => r.data.payload), [{ weeklySessions: 5 }]);
  assert.ok(
    f.protocol.rejected.some((entry) => entry.table === 'goals' && entry.method === 'POST' && entry.received === null),
  );
  closeAllApps();

  /* 9. Erro sem objeto: null e undefined não podem derrubar a promise de
        flush() nem a recuperação. */
  const broken = await device({}, { uid: EXTRA.I });
  const locks = broken.w.navigator.locks;
  const realRequest = locks.request;
  for (const value of [null, undefined]) {
    locks.request = () => Promise.reject(value);
    assert.equal(await broken.F.cloud.flush(), false, 'flush() resolve com ' + String(value));
    assert.equal(broken.F.cloud.status, 'error');
    assert.equal(broken.$('[data-sync-retry]').hidden, false);
    assert.equal(broken.$('[data-sync-protocol]').hidden, true);
  }
  locks.request = realRequest;
  await flush(broken);
  assert.equal(broken.F.cloud.status, 'synced');
  locks.request = () => Promise.reject(undefined);
  await assert.rejects(broken.F.cloud.recover(EXTRA.I, {}), /Não foi possível recuperar os dados da conta/);
  assert.equal(broken.F.cloud.status, 'error');
  locks.request = realRequest;
  closeAllApps();

  console.log(
    'Protocolo de sincronização: cliente compatível, recusa com instrução e estado travado até recarregar, cliente antigo, ' +
      'aba antiga, cópia inicial, preservação dos dados, modo observação e erro sem objeto OK (HTTP simulado).',
  );
} finally {
  closeAllApps();
}
