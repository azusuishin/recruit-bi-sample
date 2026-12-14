import { signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { auth } from '../firebase';
import MultiSelect from '../selection/MultiSelect';
import UsersPage from '../selection/UsersPage';
import './mid.css';
import FlowPatterns from '../flow/FlowPatterns';
import { BudgetPage, ChannelPage, type EditProps, JobPage, ListPage, MonthlyPage, OverviewPage, PersonPage, TargetPage } from './pages';
import type { MidOptions } from './types';

/** タブ。stage は機能解放の段階（1：ATSのデータだけ／2：目標／3：予算） */
const TABS = [
  { hash: 'overview', label: '全体', metric: 'midOverview', stage: 1 },
  { hash: 'channel', label: '経路・紹介会社', metric: 'midChannel', stage: 1 },
  { hash: 'job', label: '求人・事業部', metric: 'midJob', stage: 1 },
  { hash: 'monthly', label: '月ごと・離脱・日数', metric: 'midMonthly', stage: 1 },
  { hash: 'flow', label: '選考フロー', metric: 'midFlow', stage: 1 },
  { hash: 'person', label: '担当者別', metric: 'midPerson', stage: 1 },
  { hash: 'list', label: '候補者一覧', metric: 'midList', stage: 1 },
  { hash: 'target', label: '目標との比較', metric: 'midTarget', stage: 2 },
  { hash: 'budget', label: '予算', metric: 'midBudget', stage: 3 },
  { hash: 'users', label: 'ユーザー管理', metric: '', stage: 0 },
] as const;
type Hash = (typeof TABS)[number]['hash'];

const DIM_ORDER = ['dept', 'cat', 'job', 'routeType', 'route', 'owner'];

const readHash = (): Hash => (TABS.find((t) => `#${t.hash}` === window.location.hash)?.hash ?? 'overview') as Hash;

export default function MidDashboard({ me }: { me: Me }) {
  const clients = me.clients.filter((c) => c.dashboard === 'mid');
  const [clientId, setClientId] = useState(clients[0].id);
  const client = clients.find((c) => c.id === clientId)!;
  const [opts, setOpts] = useState<MidOptions>();
  const [fy, setFy] = useState<number>();
  const [values, setValues] = useState<Record<string, string[]>>({});
  const [tab, setTab] = useState<Hash>(readHash);
  const [error, setError] = useState('');
  // 設定（目標・予算・選考フローの数え方）を保存したら、数字を取り直す
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const on = () => setTab(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    setOpts(undefined);
    setValues({});
    setFy(undefined);
  }, [clientId]);
  useEffect(() => {
    api<MidOptions>(`/api/metrics/midOptions?client=${encodeURIComponent(clientId)}`)
      .then((o) => {
        setOpts(o);
        setFy((cur) => cur ?? o.currentFy);
      })
      .catch((e) => setError(e.message));
  }, [clientId, version]);

  const tabs = TABS.filter((t) => (t.hash === 'users' ? !!me.canManageUsers : me.metrics.includes(t.metric)));
  const current = tabs.find((t) => t.hash === tab) ?? tabs[0];
  const params = new URLSearchParams({ client: clientId });
  if (fy) params.set('fy', String(fy));
  for (const [k, list] of Object.entries(values)) for (const v of list) params.append(k, v);
  const q = params.toString();
  const active = Object.values(values).reduce((n, l) => n + l.length, 0);
  const locked = (stage: number) => (stage === 2 ? !opts?.unlocked.targets : stage === 3 ? !opts?.unlocked.budget : false);
  const years = (opts?.years ?? []).slice(0, 3);
  const name = client.name.replace(/（サンプル）$/, '');
  const edit: EditProps | null =
    opts && fy
      ? {
          canEdit: !!me.canEditSettings,
          clientId,
          fy,
          fyLabel: `${fy}年度`,
          depts: opts.dims.find((d) => d.key === 'dept')?.values.map((v) => v.value).filter((v) => v !== '（空欄）') ?? [],
          routes: opts.dims.find((d) => d.key === 'route')?.values.map((v) => v.value).filter((v) => v !== '（空欄）') ?? [],
          stages: opts.stages,
          onSaved: () => setVersion((v) => v + 1),
        }
      : null;

  return (
    <div className="mid">
      <header className="mid-head">
        <div className="mid-wrap mid-head-in">
          <div className="mid-title-row">
            <div>
              <div className="mid-client">
                {clients.length > 1 ? (
                  <select aria-label="表示する会社" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  `${name} 様`
                )}
              </div>
              <h1>中途採用ダッシュボード</h1>
            </div>
            <div className="mid-meta">
              <span>データ基準日 {opts ? opts.asOf.replaceAll('-', '/') : '—'}</span>
              {opts?.sampleData && <span className="mid-tag">架空のサンプルデータ</span>}
              {opts?.planNote && (opts.unlocked.targets || opts.unlocked.budget) && <span className="mid-tag">目標・予算はダミー</span>}
              <span className="mid-user" title={me.email}>
                {me.roleLabel}
              </span>
              <button className="mid-out" onClick={() => signOut(auth)}>
                ログアウト
              </button>
            </div>
          </div>
          <nav className="mid-tabs" aria-label="ページ">
            {tabs.map((t) => (
              <a key={t.hash} href={`#${t.hash}`} aria-current={t.hash === current.hash ? 'page' : undefined} className={locked(t.stage) ? 'locked' : ''}>
                {t.label}
                {t.stage >= 2 && <span className="mid-stage">{locked(t.stage) ? '未解放' : `段階${t.stage}`}</span>}
              </a>
            ))}
          </nav>
        </div>
      </header>

      {current.hash !== 'users' && (
        <div className="mid-filters">
          <div className="mid-wrap mid-filters-in">
            <div className="mid-fy">
              <span className="mid-lab">年度</span>
              <div className="mid-seg" role="group" aria-label="年度">
                {years.map((y) => (
                  <button key={y.fy} aria-pressed={fy === y.fy} onClick={() => setFy(y.fy)}>
                    {y.label}
                  </button>
                ))}
              </div>
            </div>
            {DIM_ORDER.map((k) => {
              const d = opts?.dims.find((x) => x.key === k);
              return d ? (
                <MultiSelect key={k} label={d.label} values={d.values} selected={values[k] ?? []} onChange={(v) => setValues((s) => ({ ...s, [k]: v }))} />
              ) : (
                <div key={k} className="ms-btn ghost" />
              );
            })}
            <button className="mid-clear" disabled={!active} onClick={() => setValues({})}>
              {active ? `解除（${active}）` : 'すべて'}
            </button>
          </div>
        </div>
      )}

      <main className="mid-wrap mid-main" key={`${current.hash}/${version}`}>
        {error && (
          <div className="mid-error" role="alert">
            {error}
            <button onClick={() => setError('')} aria-label="閉じる">
              ×
            </button>
          </div>
        )}
        {!opts || !fy || !edit ? (
          current.hash === 'users' ? <UsersPage myEmail={me.email} /> : <div className="mid-skel" style={{ height: 480 }} />
        ) : (
          <>
            {current.hash === 'overview' && <OverviewPage q={q} onError={setError} />}
            {current.hash === 'channel' && <ChannelPage q={q} onError={setError} />}
            {current.hash === 'job' && <JobPage q={q} onError={setError} />}
            {current.hash === 'monthly' && <MonthlyPage q={q} onError={setError} />}
            {current.hash === 'flow' && <FlowPatterns metric="midFlow" q={q} clientId={clientId} canEdit={!!me.canEditSettings} onError={setError} />}
            {current.hash === 'person' && <PersonPage q={q} onError={setError} />}
            {current.hash === 'list' && <ListPage q={q} onError={setError} />}
            {current.hash === 'target' && <TargetPage q={q} onError={setError} filtered={active > 0} edit={edit} />}
            {current.hash === 'budget' && <BudgetPage q={q} onError={setError} filtered={active > 0} edit={edit} />}
            {current.hash === 'users' && <UsersPage myEmail={me.email} />}
          </>
        )}
        {opts && current.hash !== 'users' && (
          <p className="mid-foot">
            計算式：{opts.formulaStatus}。通過率は1つ前の段階からの割合（最終面接は1次通過から）。年度は情報登録日で分けています（4月始まり）。
          </p>
        )}
      </main>
    </div>
  );
}
