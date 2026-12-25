/**
 * 同時に保存しても、ほかの人の保存を消さないことのテスト（api/src/versioned.ts）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUsers, memoryUserStore, type Viewer } from '../src/core.js';
import { jsonDataSource } from '../src/data.js';
import { loadPermissions } from '../src/app.js';
import { handleSettings, memorySettingsStore, type SettingsStore } from '../src/settings.js';
import { gcsCell, memoryCell, updateCell, type VersionedCell } from '../src/versioned.js';

const data = jsonDataSource();
const perms = loadPermissions();
const editorA: Viewer = { uid: 'a', email: 'a@our-company.test', role: 'editor' };
const editorB: Viewer = { uid: 'b', email: 'b@our-company.test', role: 'editor' };
const save = (who: Viewer, store: SettingsStore, body: Record<string, unknown>) =>
  handleSettings(who, perms.roles[who.role], 'donuts-mid', 'POST', { client: 'donuts-mid', ...body }, store, data);
const target = (n: number) => ({ byDept: { 開発: n } });

test('読んでから書くまでの間にほかの人が書いたら、最新を読み直して当て直す（両方の変更が残る）', async () => {
  const inner = memoryCell<string[]>([]);
  let sneak = true;
  // 1回目の書き込みの直前に、ほかの人が「B」を足す
  const cell: VersionedCell<string[]> = {
    read: () => inner.read(),
    write: async (v, ver) => {
      if (sneak) {
        sneak = false;
        const cur = await inner.read();
        await inner.write([...cur.value, 'B'], cur.version);
      }
      return inner.write(v, ver);
    },
  };
  await updateCell(cell, (cur) => ({ value: [...cur, 'A'], out: null }));
  assert.deepEqual(inner.peek(), ['B', 'A']);
});

test('設定：2人が同時に別の部分（目標と選考フロー）を保存しても、両方残る', async () => {
  const store = memorySettingsStore();
  const [r1, r2] = await Promise.all([
    save(editorA, store, { section: 'targets', fy: '2026', value: target(5) }),
    save(editorB, store, { section: 'flow', value: { counted: ['1次面接', '最終面接'], merge: [] } }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const s = (await store.cell('donuts-mid').read()).value!;
  assert.ok(s.targets?.['2026']);
  assert.deepEqual(s.flow?.counted, ['1次面接', '最終面接']);
  assert.deepEqual(s.revs, { 'targets:2026': 1, flow: 1 });
});

test('設定：開いてからほかの人が同じ部分を保存していたら、上書きせずに 409 で知らせる', async () => {
  const store = memorySettingsStore();
  // AさんもBさんも、版0の状態で画面を開いた
  assert.equal((await save(editorB, store, { section: 'targets', fy: '2026', value: target(7), baseRev: 0 })).status, 200);
  const late = await save(editorA, store, { section: 'targets', fy: '2026', value: target(3), baseRev: 0 });
  assert.equal(late.status, 409);
  assert.match((late.body as { error: string }).error, /ほかの人が先に/);
  const s = (await store.cell('donuts-mid').read()).value!;
  assert.equal(s.targets?.['2026'].byDept['開発'], 7); // Bさんの保存が残る
  // 最新の版（1）で開き直せば保存できる
  assert.equal((await save(editorA, store, { section: 'targets', fy: '2026', value: target(3), baseRev: 1 })).status, 200);
  // 別の年度は別の部分なので、版0のままでも保存できる
  assert.equal((await save(editorA, store, { section: 'targets', fy: '2025', value: target(1), baseRev: 0 })).status, 200);
});

test('ユーザー管理：2人が同時に閲覧者を足しても、両方残る', async () => {
  const store = memoryUserStore();
  const add = (who: Viewer, email: string) => handleUsers(who, 'POST', {}, { email, role: 'staff', clientId: 'donuts-mid' }, store, data, perms);
  const [r1, r2] = await Promise.all([add(editorA, 'one@donuts.test'), add(editorB, 'two@donuts.test')]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.deepEqual((await store.list()).map((u) => u.email).sort(), ['one@donuts.test', 'two@donuts.test']);
});

test('Cloud Storage：書くときに読んだときの世代を送り、先に書かれていたら（412）書かない', async () => {
  const calls: string[] = [];
  let generation = '5';
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (!init?.method) return new Response('{"a":1}', { status: 200, headers: { 'x-goog-generation': generation } });
    const want = new URL(url).searchParams.get('ifGenerationMatch');
    if (want !== generation) return new Response('', { status: 412 });
    generation = String(Number(generation) + 1);
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  const cell = gcsCell<{ a: number }>('az-bi-dnt-private', 'settings-donuts-mid.json', { a: 0 }, async () => 'token', fakeFetch);
  const r = await cell.read();
  assert.deepEqual(r, { value: { a: 1 }, version: '5' });
  assert.equal(await cell.write({ a: 2 }, '5'), true);
  assert.equal(await cell.write({ a: 3 }, '5'), false); // 古い世代では書けない
  assert.ok(calls[1].includes('ifGenerationMatch=5'));
});
