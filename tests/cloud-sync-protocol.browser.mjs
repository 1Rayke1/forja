/* Chromium real, SDK real, HTTP simulado. Confirma o que só o navegador prova:
   o cabeçalho do protocolo sai nas escritas (com o preflight CORS) e a recusa
   do servidor vira uma instrução visível, sem perder dados. Nenhuma conexão
   com o Supabase real. */
import assert from 'node:assert/strict';
import { launchBrowser, startServer, waitReady, waitLogin } from './helpers/browser.mjs';
import { AuthFixture, USERS, PROFILE, AUTH_URL, SYNC_PROTOCOL_HEADER } from './helpers/auth-fixture.mjs';
import { installBrowserAuth } from './helpers/browser-auth.mjs';

const f = new AuthFixture(),
  server = await startServer(),
  browser = await launchBrowser();
f.protocol.mode = 'enforce';
const url = server.origin + '/forja/';
const preflights = [];
const isWrite = (method) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method);
/* Depois do boot o aplicativo pode navegar de novo (perfil concluído sai do
   onboarding para o início) e destruir o contexto de execução. Espera o
   documento assentar: enquanto uma navegação começar dentro da janela de
   quietude, espera o novo documento ficar pronto e recomeça. */
const settleNavigation = async (page, quiet = 300) => {
  for (let hops = 0; ; hops++) {
    if (hops > 10) throw new Error('o aplicativo não parou de navegar depois do recarregamento');
    try {
      await page.waitForNavigation({ waitUntil: 'load', timeout: quiet });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
      break;
    }
    await waitReady(page);
  }
  await waitReady(page);
};
/* Avaliação no documento assentado: se uma navegação tardia destruir o
   contexto, assenta de novo, espera a prontidão combinada e repete a MESMA
   avaliação. Qualquer outro erro é propagado — o teste não fica permissivo. */
const settledEvaluate = async (page, fn, ready = () => waitReady(page)) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.evaluate(fn);
    } catch (error) {
      const navigated = /Execution context was destroyed|Cannot find context|Inspected target navigated|Frame was detached/i.test(
        error?.message || '',
      );
      if (!navigated || attempt >= 3) throw error;
      await settleNavigation(page);
      await ready();
    }
  }
};
try {
  const context = await browser.createBrowserContext(),
    page = await context.newPage();
  await installBrowserAuth(page, f, server.origin, { local: {} });
  page.on('request', (request) => {
    if (request.method() === 'OPTIONS' && request.url().startsWith(AUTH_URL + '/rest/v1/'))
      preflights.push({
        url: request.url(),
        method: request.headers()['access-control-request-method'] || '',
        requested: (request.headers()['access-control-request-headers'] || '').toLowerCase(),
      });
  });
  f.oauthUser = USERS.A;
  await page.goto(url + 'login.html');
  await waitLogin(page);
  await page.click('#google-login');
  await page.waitForSelector('html[data-forja-auth="ready"]');
  await waitReady(page);

  await page.evaluate((profile) => {
    const F = window.Forja,
      k = F.KEYS;
    const writes = [
      [k.profile, profile],
      [k.goals, { weeklySessions: 4 }],
      [k.preferences, { sound: false }],
      [k.routines, { weights: [{ id: 'rotina-P', name: 'Protocolo', modality: 'weights', sections: { main: [{ id: 'ex-1', name: 'Remada', sets: 3 }] } }], calisthenics: [] }],
      [k.history, [{ id: 'registro-P', modality: 'weights', date: '2026-12-01', completedSets: 3, totals: { volumeKg: 60 } }]],
      [k.appearance, { contrast: true }],
    ];
    for (const [key, value] of writes) if (!F.store.write(key, value).ok) throw Error('write failed');
  }, PROFILE);
  await page.waitForFunction(() => Forja.cloud.status === 'synced');
  assert.equal(new Set([...f.rows.keys()].map((key) => JSON.parse(key)[0])).size, 7);
  const writes = f.requests.filter((request) => isWrite(request.method) && request.url.includes('/rest/v1/'));
  assert.ok(writes.length >= 7);
  for (const request of writes) assert.equal(request.headers[SYNC_PROTOCOL_HEADER], '1');
  for (const request of f.requests.filter((r) => !isWrite(r.method)))
    assert.equal(request.headers[SYNC_PROTOCOL_HEADER], undefined);
  assert.deepEqual(f.protocol.rejected, []);
  // O navegador anuncia o cabeçalho no preflight de cada escrita, e só nelas.
  const writePreflights = preflights.filter((entry) => isWrite(entry.method));
  assert.ok(writePreflights.length > 0, 'nenhum preflight CORS de escrita observado');
  assert.ok(writePreflights.every((entry) => entry.requested.includes(SYNC_PROTOCOL_HEADER)));
  assert.ok(
    preflights.filter((entry) => !isWrite(entry.method)).every((entry) => !entry.requested.includes(SYNC_PROTOCOL_HEADER)),
  );

  // O servidor passa a aceitar apenas outro protocolo: instrução visível.
  f.protocol.supported = ['2'];
  await page.evaluate(() => Forja.store.write(Forja.KEYS.goals, { weeklySessions: 5 }));
  await page.waitForFunction(() => Forja.cloud.status === 'protocol');
  const state = await page.evaluate(() => ({
    label: document.querySelector('[data-sync-status]').textContent,
    noticeHidden: document.querySelector('[data-sync-protocol]').hidden,
    notice: document.querySelector('[data-sync-protocol]').textContent,
    reload: Boolean(document.querySelector('[data-sync-protocol-reload]')),
    retryHidden: document.querySelector('[data-sync-retry]').hidden,
    goals: Forja.store.read(Forja.KEYS.goals).value,
    toast: document.querySelector('#toast')?.hidden === false ? document.querySelector('#toast').textContent : null,
  }));
  assert.match(state.label, /incompatível/);
  assert.match(state.label, /Recarregue a página/);
  assert.equal(state.noticeHidden, false);
  assert.match(state.notice, /protocolo de sincronização/);
  assert.equal(state.reload, true);
  assert.equal(state.retryHidden, true);
  assert.deepEqual(state.goals, { weeklySessions: 5 });
  if (state.toast !== null) assert.match(state.toast, /Recarregue a página/);
  assert.deepEqual(f.protocol.rejected.map((entry) => entry.received), ['1']);

  // O estado fica travado: novas edições não geram nova tentativa.
  const rejected = f.protocol.rejected.length;
  await page.evaluate(() => {
    if (!Forja.store.write(Forja.KEYS.preferences, { sound: true }).ok) throw Error('write failed');
  });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(f.protocol.rejected.length, rejected, 'nenhuma nova tentativa depois da recusa');
  assert.equal(await page.evaluate(() => Forja.cloud.status), 'protocol');
  assert.equal(await page.evaluate(() => document.querySelector('[data-sync-protocol]').hidden), false);

  // "Recarregar agora" pela própria interface: recarrega (novo código) e
  // sincroniza de novo, sem perder nada.
  f.protocol.supported = ['1'];
  await page.evaluate(() => {
    window.__forjaAntesDoRecarregamento = true;
  });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('[data-sync-protocol-reload]')]);
  await waitReady(page);
  // O perfil já está concluído: o boot do onboarding segue para o início. Só
  // depois que essa navegação assenta é que o estado é lido.
  await settleNavigation(page);
  assert.equal(
    await settledEvaluate(page, () => window.__forjaAntesDoRecarregamento === undefined),
    true,
    'a página foi recarregada pelo link',
  );
  await page.waitForFunction(() => Forja.cloud.status === 'synced');
  const after = await settledEvaluate(
    page,
    () => ({
      noticeHidden: document.querySelector('[data-sync-protocol]').hidden,
      goals: Forja.store.read(Forja.KEYS.goals).value,
      preferences: Forja.store.read(Forja.KEYS.preferences).value,
      profile: Forja.store.read(Forja.KEYS.profile).value.nomeExibicao || null,
      routines: Forja.store.read(Forja.KEYS.routines).value.weights.map((r) => r.id),
      history: Forja.store.read(Forja.KEYS.history).value.map((r) => r.id),
    }),
    () => page.waitForFunction(() => Forja.cloud.status === 'synced'),
  );
  assert.equal(after.noticeHidden, true);
  assert.deepEqual(after.goals, { weeklySessions: 5 });
  assert.deepEqual(after.preferences, { sound: true });
  assert.deepEqual(after.routines, ['rotina-P']);
  assert.deepEqual(after.history, ['registro-P']);
  const goals = [...f.rows].find(([key]) => JSON.parse(key)[0] === 'goals');
  assert.deepEqual(goals[1].data.payload, { weeklySessions: 5 });
  console.log(
    'Chromium: cabeçalho do protocolo nas escritas com preflight CORS, recusa com instrução visível e estado travado, ' +
      'dados preservados e retomada pelo link "Recarregar agora" OK.',
  );
} finally {
  await browser.close();
  await server.close();
}
