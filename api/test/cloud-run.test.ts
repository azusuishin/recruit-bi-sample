/**
 * Cloud Run 版（会社ごとの公開先）の守り：1社だけを扱うことと、置き場のファイルが変わったら読み直すこと。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handleApi, type Viewer } from '../src/core.js';
import { jsonDataSource, onlyClient, reloadingDataSource } from '../src/data.js';
import { loadPermissions } from '../src/app.js';

const admin: Viewer = { uid: 'a', email: 'admin@example.test', role: 'admin' };

test('1社だけの公開先では、自社担当でもほかの会社は見えない（一覧にも出ない）', () => {
  const ds = onlyClient(jsonDataSource(), 'donuts-mid');
  const perms = loadPermissions();
  const me = handleApi(admin, 'me', {}, ds, perms);
  assert.deepEqual((me.body as { clients: { id: string }[] }).clients.map((c) => c.id), ['donuts-mid']);
  assert.equal(handleApi(admin, 'metrics/options', { client: 'genetec-28' }, ds, perms).status, 403);
  assert.equal(handleApi(admin, 'metrics/midOverview', { client: 'donuts-mid' }, ds, perms).status, 200);
  assert.equal(handleApi(admin, 'metrics/midOverview', {}, ds, perms).status, 200, '会社の指定が無くても、その1社になる');
});

test('置き場のファイルが変わったら読み直し、変わらなければ前のまま', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bi-'));
  writeFileSync(path.join(dir, 'a.json'), '1');
  let made = 0;
  const ds = reloadingDataSource(() => {
    made++;
    return jsonDataSource();
  }, dir, 0);
  await new Promise((r) => setTimeout(r, 5));
  ds.clients();
  assert.equal(made, 1, '変わっていなければ読み直さない');
  writeFileSync(path.join(dir, 'a.json'), '22');
  await new Promise((r) => setTimeout(r, 5));
  ds.clients();
  assert.equal(made, 2, '変わったら読み直す');
});
