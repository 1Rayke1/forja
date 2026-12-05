import assert from 'node:assert/strict';
import { boot, closeAllApps, makeRoutine, routinesStore } from './helpers/harness.mjs';
import { AuthFixture, USERS } from './helpers/auth-fixture.mjs';

const makeDevice = async (fixture, local = {}) => {
  const app = await boot(local, 'onboarding/index.html', { fixture, noProfile: true });
  await app.F.ready;
  return app;
};
const flush = async (app) => {
  assert.equal(await app.F.cloud.flush(), true, 'a sincronização deveria concluir');
  assert.equal(app.F.cloud.status, 'synced');
};
const rowsFor = (fixture, table, uid = USERS.A) =>
  [...fixture.rows.entries()]
    .filter(([key, row]) => JSON.parse(key)[0] === table && row.user_id === uid)
    .map(([, row]) => row);
const routineIds = (fixture) => rowsFor(fixture, 'routines').map((row) => row.id).sort();
const settingPayload = (fixture) => rowsFor(fixture, 'user_settings')[0]?.data.payload || {};
const tombstoneKey = (id) => JSON.stringify(['routines', id]);

async function testRoutineDeleteAndConflictingDevice() {
  const fixture = new AuthFixture();
  try {
    const removed = makeRoutine('calisthenics', 'Rotina a excluir', [{ name: 'Flexão' }], 'routine-delete');
    const kept = makeRoutine('calisthenics', 'Rotina preservada', [{ name: 'Barra fixa' }], 'routine-keep');
    const weights = makeRoutine('weights', 'Musculação preservada', [{ name: 'Remada' }], 'routine-weights');
    const seed = { 'forja-treino-rotinas-v1': routinesStore([removed, kept], [weights]) };

    const deletingDevice = await boot(seed, 'treino/calistenia.html', { fixture });
    await deletingDevice.F.ready;
    const K = deletingDevice.F.KEYS;
    await flush(deletingDevice);
    const editingDevice = await makeDevice(fixture);
    assert.deepEqual(routineIds(fixture), [removed.id, kept.id, weights.id].sort());

    // A segunda versão fica offline com uma edição conflitante na rotina que
    // será excluída e uma edição independente na rotina que deve sobreviver.
    fixture.failSync = true;
    const conflictList = editingDevice.F.state.routines.calisthenics;
    conflictList.find((routine) => routine.id === removed.id).name = 'Edição concorrente no dispositivo B';
    conflictList.find((routine) => routine.id === kept.id).name = 'Rotina preservada editada no dispositivo B';
    assert.equal(editingDevice.F.saveRoutines(), true);
    await new Promise((resolve) => setTimeout(resolve, 260)); // deixa a tentativa agendada falhar offline
    fixture.failSync = false;

    // Exercita a exclusão confirmada pela tela, incluindo seu caminho real de
    // persistência via saveRoutines; o sync deve publicar o tombstone.
    deletingDevice.click(`[data-routine-id="${removed.id}"] .routine-tools .danger-button`);
    await deletingDevice.modal('delete');
    assert.ok(!deletingDevice.data(K.routines).calisthenics.some((routine) => routine.id === removed.id));
    await flush(deletingDevice);

    const tombstone = tombstoneKey(removed.id);
    assert.equal(settingPayload(fixture).removed?.[tombstone], true, 'o ID excluído precisa ficar tombstonado');
    assert.deepEqual(routineIds(fixture), [kept.id, weights.id].sort(), 'a exclusão precisa chegar às linhas remotas');
    assert.equal(rowsFor(fixture, 'routines').find((row) => row.id === kept.id).data.payload.record.name,
      kept.name, 'a rotina não alterada deve permanecer íntegra');

    await flush(editingDevice);
    const editedStore = editingDevice.data(K.routines);
    assert.ok(!editedStore.calisthenics.some((routine) => routine.id === removed.id),
      'o tombstone deve vencer edição conflitante da rotina excluída');
    assert.equal(editedStore.calisthenics.find((routine) => routine.id === kept.id).name,
      'Rotina preservada editada no dispositivo B', 'a alteração em outra rotina deve ser mesclada');
    const conflicts = JSON.parse(editingDevice.w.localStorage.getItem(
      'forja-auth-sync-v1:' + USERS.A + ':conflicts') || '[]');
    assert.ok(conflicts.some((entry) => JSON.stringify(entry).includes('Edição concorrente no dispositivo B')),
      'a versão concorrente da rotina removida deve ser arquivada');

    // Sincronizações repetidas são idempotentes: não recriam o ID removido e
    // não duplicam nem descartam as rotinas preservadas.
    await flush(deletingDevice);
    await flush(editingDevice);
    await flush(deletingDevice);
    assert.deepEqual(routineIds(fixture), [kept.id, weights.id].sort());
    assert.equal(new Set(routineIds(fixture)).size, 2);
    assert.equal(settingPayload(fixture).removed?.[tombstone], true);
    assert.equal(rowsFor(fixture, 'routines').find((row) => row.id === kept.id).data.payload.record.name,
      'Rotina preservada editada no dispositivo B');
    assert.equal(rowsFor(fixture, 'routines').find((row) => row.id === weights.id).data.payload.record.name,
      weights.name, 'rotina de outra modalidade também deve ser preservada');
    console.log('Rotinas cloud 1/3: exclusão, tombstone, conflito, preservação e repetição OK.');
  } finally {
    closeAllApps();
  }
}

async function testStaleLocalAndRemoteRows() {
  const fixture = new AuthFixture();
  try {
    const removed = makeRoutine('calisthenics', 'Rotina antiga removida', [{ name: 'Agachamento' }], 'routine-stale');
    const kept = makeRoutine('calisthenics', 'Rotina atual', [{ name: 'Prancha' }], 'routine-current');
    const seed = { 'forja-treino-rotinas-v1': routinesStore([removed, kept], []) };
    const deletingDevice = await makeDevice(fixture, seed);
    const K = deletingDevice.F.KEYS;
    await flush(deletingDevice);

    deletingDevice.F.state.routines.calisthenics = deletingDevice.F.state.routines.calisthenics
      .filter((routine) => routine.id !== removed.id);
    assert.equal(deletingDevice.F.saveRoutines(), true);
    await flush(deletingDevice);

    // Este aparelho já tinha sincronizado a exclusão e guardou uma base sem o
    // ID. Em seguida, uma cópia antiga recoloca a rotina localmente (situação
    // que a proteção anterior deixava passar quando `saved` era truthy).
    const staleDevice = await makeDevice(fixture);
    const tombstone = tombstoneKey(removed.id);
    const base = JSON.parse(staleDevice.w.localStorage.getItem('forja-auth-sync-v1:' + USERS.A + ':base'));
    assert.equal(base[JSON.stringify(['user_settings', ''])].removed?.[tombstone], true,
      'o dispositivo deve ter recebido o tombstone antes da cópia antiga');
    const currentKept = staleDevice.F.state.routines.calisthenics.find((routine) => routine.id === kept.id);
    assert.ok(currentKept);
    assert.equal(staleDevice.F.store.write(K.routines, routinesStore([currentKept, removed], [])).ok, true);
    await staleDevice.reload();
    await staleDevice.F.ready;
    assert.ok(!staleDevice.F.state.routines.calisthenics.some((routine) => routine.id === removed.id),
      'dados locais antigos não podem ressuscitar rotina com tombstone e base já salva');
    await flush(staleDevice);
    assert.deepEqual(routineIds(fixture), [kept.id]);
    assert.ok(staleDevice.F.state.routines.calisthenics.some((routine) => routine.id === kept.id),
      'a rotina não excluída precisa continuar disponível após carregar dados antigos');

    // Simula uma versão antiga de outro cliente gravando novamente a linha
    // remota e sobrescrevendo `user_settings` sem conhecer os tombstones. A
    // cópia em `base` ainda precisa restaurar a metadata antes de remover a linha.
    const codec = staleDevice.F.cloudCodec;
    const staleEncoded = codec.encode({ [K.routines]: JSON.stringify(routinesStore([removed], [])) });
    const payload = staleEncoded[codec.address('routines', removed.id)];
    fixture.rows.set(JSON.stringify(['routines', USERS.A, removed.id]), {
      id: removed.id,
      user_id: USERS.A,
      data: { format: 1, rev: 'legacy-stale-revision', payload },
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const settingsRow = rowsFor(fixture, 'user_settings')[0];
    const legacySettings = { ...settingsRow.data.payload };
    delete legacySettings.removed;
    settingsRow.data = { ...settingsRow.data, rev: 'legacy-settings-without-tombstone', payload: legacySettings };
    await flush(staleDevice);
    assert.deepEqual(routineIds(fixture), [kept.id], 'a linha remota antiga deve ser removida novamente');
    assert.equal(settingPayload(fixture).removed?.[tombstone], true);
    await flush(staleDevice);
    assert.deepEqual(routineIds(fixture), [kept.id], 'o reenvio repetido continua idempotente');
    console.log('Rotinas cloud 2/3: cópia local antiga e linha remota legada não ressuscitam rotina.');
  } finally {
    closeAllApps();
  }
}

async function testLegacyRemoteDeletionBecomesTombstone() {
  const fixture = new AuthFixture();
  try {
    const removed = makeRoutine('weights', 'Rotina removida por cliente antigo', [{ name: 'Supino' }], 'routine-legacy-delete');
    const kept = makeRoutine('weights', 'Rotina sobrevivente', [{ name: 'Levantamento terra' }], 'routine-legacy-keep');
    const seed = { 'forja-treino-rotinas-v1': routinesStore([], [removed, kept]) };
    const app = await makeDevice(fixture, seed);
    await flush(app);
    const rowKey = JSON.stringify(['routines', USERS.A, removed.id]);
    assert.ok(fixture.rows.has(rowKey));

    // Representa a exclusão física de uma versão antiga que ainda não escrevia
    // tombstones. A base local permite reconhecer que a ausência é uma exclusão.
    fixture.rows.delete(rowKey);
    await flush(app);
    assert.ok(!app.data(app.F.KEYS.routines).weights.some((routine) => routine.id === removed.id));
    assert.deepEqual(routineIds(fixture), [kept.id]);
    assert.equal(settingPayload(fixture).removed?.[tombstoneKey(removed.id)], true,
      'uma ausência remota observada contra a base deve ser promovida a tombstone');
    await flush(app);
    assert.deepEqual(routineIds(fixture), [kept.id]);
    console.log('Rotinas cloud 3/3: exclusão física legada é promovida a tombstone.');
  } finally {
    closeAllApps();
  }
}

await testRoutineDeleteAndConflictingDevice();
await testStaleLocalAndRemoteRows();
await testLegacyRemoteDeletionBecomesTombstone();
console.log('Sincronização de rotinas: tombstones, versões concorrentes, dados antigos e idempotência OK.');
