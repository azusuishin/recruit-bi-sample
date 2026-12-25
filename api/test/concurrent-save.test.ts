/**
 * 同時に保存しても、ほかの人の変更が消えないことのテスト。
 * サーバーが2台動いていると、それぞれが少し前に読んだ一覧を覚えている。
 * 保存のときに覚えていた古い一覧に足して書き戻すと、もう1台で足した人が消えてしまう。
 * 保存の直前には必ず置き場から読み直すことを確かめる。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPermissions } from '../src/app.js';
import { handleUsers, type UserEntry, type UserStore } from '../src/core.js';
import { jsonDataSource } from '../src/data.js';
import { type ClientSettings, handleSettings, type SettingsStore } from '../src/settings.js';

/** 置き場を共有し、それぞれ「最初に読んだ内容」を覚えている台（サーバー1台分） */
function cachedUserStore(shared: { list: UserEntry[] }): UserStore {
  let cache: UserEntry[] | null = null;
  return {
    async list(fresh) {
      if (!fresh && cache) return cache;
      cache = [...shared.list];
      return cache;
    },
    async save(l) {
      shared.list = [...l];
      cache = [...l];
    },
  };
}

function cachedSettingsStore(shared: Record<string, ClientSettings>): SettingsStore {
  const cache = new Map<string, ClientSettings>();
  return {
    async all(ids, fresh) {
      const out: Record<string, ClientSettings> = {};
      for (const id of ids) {
        if (fresh || !cache.has(id)) cache.set(id, structuredClone(shared[id] ?? {}));
        out[id] = cache.get(id)!;
      }
      return out;
    },
    async save(id, s) {
      shared[id] = structuredClone(s);
      cache.set(id, structuredClone(s));
    },
  };
}

const editor = { uid: 'e', email: 'editor@our-company.test', role: 'editor' };

test('ユーザー管理：2台のサーバーで別々に人を足しても、両方とも残る', async () => {
  const perms = loadPermissions();
  const data = jsonDataSource();
  const shared = { list: [] as UserEntry[] };
  const a = cachedUserStore(shared);
  const b = cachedUserStore(shared);
  // 両方の台が、まだ誰もいない一覧を覚えている
  await handleUsers(editor, 'GET', {}, undefined, a, data, perms);
  await handleUsers(editor, 'GET', {}, undefined, b, data, perms);
  await handleUsers(editor, 'POST', {}, { email: 'one@sample-a.test', role: 'staff', clientId: 'sample-a' }, a, data, perms);
  await handleUsers(editor, 'POST', {}, { email: 'two@sample-a.test', role: 'staff', clientId: 'sample-a' }, b, data, perms);
  assert.deepEqual(shared.list.map((u) => u.email).sort(), ['one@sample-a.test', 'two@sample-a.test']);
  // 削除も、最新の一覧から消す
  await handleUsers(editor, 'DELETE', { email: 'one@sample-a.test' }, undefined, b, data, perms);
  await handleUsers(editor, 'POST', {}, { email: 'three@sample-a.test', role: 'staff', clientId: 'sample-a' }, a, data, perms);
  assert.deepEqual(shared.list.map((u) => u.email).sort(), ['three@sample-a.test', 'two@sample-a.test']);
});

test('設定：2台のサーバーで別々の種類を保存しても、両方とも残る', async () => {
  const perms = loadPermissions();
  const data = jsonDataSource();
  const role = perms.roles.editor;
  const shared: Record<string, ClientSettings> = {};
  const a = cachedSettingsStore(shared);
  const b = cachedSettingsStore(shared);
  await handleSettings(editor, role, 'donuts-mid', 'GET', undefined, a, data);
  await handleSettings(editor, role, 'donuts-mid', 'GET', undefined, b, data);
  const r1 = await handleSettings(editor, role, 'donuts-mid', 'POST', { section: 'flow', value: { counted: ['1次面接', '最終面接'], merge: [] } }, a, data);
  assert.equal(r1.status, 200);
  const r2 = await handleSettings(editor, role, 'donuts-mid', 'POST', { section: 'features', value: { range: 'ats', options: [] } }, b, data);
  assert.equal(r2.status, 200);
  assert.ok(shared['donuts-mid'].flow, '先に保存した選考フローの数え方が残っている');
  assert.ok(shared['donuts-mid'].features, 'あとから保存した機能の範囲も入っている');
});
