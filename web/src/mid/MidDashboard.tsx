import { signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { auth } from '../firebase';
import MultiSelect from '../selection/MultiSelect';
import UsersPage from '../selection/UsersPage';
import './mid.css';
import FeaturePanel, { FeatureBadge } from '../features/FeaturePanel';
import FlowPatterns from '../flow/FlowPatterns';
import { BudgetPage, ChannelPage, EducationPage, type EditProps, JobPage, ListPage, MonthlyPage, OverviewPage, PersonPage, TargetPage } from './pages';
import type { MidOptions } from './types';
import { LeadtimePage } from './LeadtimePage';
import { PatternProgressCard } from './PatternProgress';

/** タブ。need はそのタブに必要な機能（無いものは基本の型＝ATSデータだけで出る） */
const TABS = [
  { hash: 'overview', label: '全体', metric: 'midOverview', stage: 1 },
  { hash: 'channel', label: '経路・紹介会社', metric: 'midChannel', stage: 1 },
  { hash: 'job', label: '求人・事業部', metric: 'midJob', stage: 1 },
  { hash: 'monthly', label: '月ごと・離脱', metric: 'midMonthly', stage: 1 },
  { hash: 'leadtime', label: 'リードタイム', metric: 'midLeadtime', stage: 1 },
  { hash: 'flow', label: '選考フロー', metric: 'midFlow', stage: 1 },
  { hash: 'person', label: '担当者別', metric: 'midPerson', stage: 1 },
  { hash: 'list', label: '候補者一覧', metric: 'midList', stage: 1 },
  { hash: 'education', label: '学歴（偏差値）', metric: 'midEducation', stage: 1, need: 'education' },
  { hash: 'target', label: '目標との比較', metric: 'midTarget', stage: 2, need: 'targets' },
  { hash: 'budget', label: '予算', metric: 'midBudget', stage: 3, need: 'budget' },
  { hash: 'users', label: 'ユーザー管理', metric: '', stage: 0 },
] as const;

/** 機能の設定から、出るタブを決める（画面の切り替えの前に、設定画面のプレビューにも使う） */
function tabsFor(f: { range: string; options: string[] }) {
  const ranges = ['ats', 'kpi', 'budget'];
  const r = ranges.indexOf(f.range);
  return {
    targets: r >= 1,
    budget: r >= 2,
    education: f.options.includes('deviation'),
  };
}
type Hash = (typeof TABS)[number]['hash'];

const DIM_ORDER = ['dept', 'cat', 'job', 'routeType', 'route', 'owner', 'devBand', 'uniGroup'];
/** オプションで増える絞り込み（オプションを使わない会社では枠も出さない） */
const OPTION_DIMS = ['devBand', 'uniGroup'];

/** 率の割り方の説明（画面の下に出す） */
const RATE_NOTE: Record<string, string> = {
  decided: 'その段階の結果が出た人だけで割ります。結果を待っている人は、その段階の率からだけ外します',
  closed: 'いま選考中の人を、すべての率から外します',
  all: '選考中の人も含めて全員で割ります。新しい時期ほど低く出ます',
};

const readHash = (): Hash => (TABS.find((t) => `#${t.hash}` === window.location.hash)?.hash ?? 'overview') as Hash;

export default function MidDashboard({ me }: { me: Me }) {
  const clients = me.clients.filter((c) => c.dashboard === 'mid');
  const [clientId, setClientId] = useState(clients[0].id);
  const client = clients.find((c) => c.id === clientId)!;
  const [opts, setOpts] = useState<MidOptions>();
  const [fy, setFy] = useState<number>();
  // 率の割り方（空なら計算式の初めの値）
  const [rateBase, setRateBase] = useState('');
  const [values, setValues] = useState<Record<string, string[]>>({});
  const [tab, setTab] = useState<Hash>(readHash);
  const [error, setError] = useState('');
  // 設定（目標・予算・選考フローの数え方・機能の範囲）を保存したら、数字を取り直す
  const [version, setVersion] = useState(0);
  const [featOpen, setFeatOpen] = useState(false);

  useEffect(() => {
    const on = () => setTab(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    setOpts(undefined);
    setValues({});
    setFy(undefined);
    setRateBase('');
  }, [clientId]);
  useEffect(() => {
    api<MidOptions>(`/api/metrics/midOptions?client=${encodeURIComponent(clientId)}`)
      .then((o) => {
        setOpts(o);
        setFy((cur) => cur ?? o.currentFy);
      })
      .catch((e) => setError(e.message));
  }, [clientId, version]);

  const allowed = opts ? opts.tabs : { targets: false, budget: false, education: false };
  const tabs = TABS.filter((t) => (t.hash === 'users' ? !!me.canManageUsers : me.metrics.includes(t.metric) && (!('need' in t) || allowed[t.need])));
  const current = tabs.find((t) => t.hash === tab) ?? tabs[0];
  const params = new URLSearchParams({ client: clientId });
  if (fy) params.set('fy', String(fy));
  if (rateBase) params.set('rateBase', rateBase);
  for (const [k, list] of Object.entries(values)) for (const v of list) params.append(k, v);
  const q = params.toString();
  const active = Object.values(values).reduce((n, l) => n + l.length, 0);
  // 機能は使っているが、目標・予算がまだ入っていないタブ
  const locked = (stage: number) => (stage === 2 ? !opts?.hasPlan.targets : stage === 3 ? !opts?.hasPlan.budget : false);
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
              {opts?.planNote && (opts.tabs.targets || opts.tabs.budget) && <span className="mid-tag">目標・予算はダミー</span>}
              {opts && <FeatureBadge features={opts.features} catalog={me.featureCatalog} onClick={me.canEditSettings ? () => setFeatOpen(true) : undefined} />}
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
                {t.stage >= 2 && <span className="mid-stage">{locked(t.stage) ? '未入力' : `段階${t.stage}`}</span>}
                {'need' in t && t.need === 'education' && <span className="mid-stage opt">オプション</span>}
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
            {DIM_ORDER.filter((k) => !OPTION_DIMS.includes(k) || opts?.dims.some((x) => x.key === k)).map((k) => {
              const d = opts?.dims.find((x) => x.key === k);
              return d ? (
                <MultiSelect key={k} label={d.label} values={d.values} selected={values[k] ?? []} onChange={(v) => setValues((s) => ({ ...s, [k]: v }))} />
              ) : (
                <div key={k} className="ms-btn ghost" />
              );
            })}
            {opts && (
              <label className="mid-base">
                <span className="mid-lab">率の割り方</span>
                <select value={rateBase || opts.rateBase} onChange={(e) => setRateBase(e.target.value)}>
                  {opts.rateBases.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="mid-clear" disabled={!active} onClick={() => setValues({})}>
              {active ? `解除（${active}）` : 'すべて'}
            </button>
          </div>
        </div>
      )}

      {featOpen && opts && (
        <FeaturePanel
          clientId={clientId}
          clientName={`${name}様`}
          features={opts.features}
          catalog={me.featureCatalog}
          tabsFor={(f) => {
            const a = tabsFor(f);
            return TABS.filter((t) => t.hash !== 'users' && (!('need' in t) || a[t.need])).map((t) => t.label);
          }}
          onClose={() => setFeatOpen(false)}
          onSaved={() => {
            setFeatOpen(false);
            setVersion((v) => v + 1);
          }}
        />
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
            {current.hash === 'leadtime' && <LeadtimePage q={q} onError={setError} />}
            {current.hash === 'flow' && (
              <>
                <FlowPatterns metric="midFlow" q={q} clientId={clientId} canEdit={!!me.canEditSettings} onError={setError} />
                <PatternProgressCard q={q} onError={setError} />
              </>
            )}
            {current.hash === 'person' && <PersonPage q={q} onError={setError} />}
            {current.hash === 'education' && <EducationPage q={q} onError={setError} />}
            {current.hash === 'list' && <ListPage q={q} onError={setError} />}
            {current.hash === 'target' && <TargetPage q={q} onError={setError} filtered={active > 0} edit={edit} />}
            {current.hash === 'budget' && <BudgetPage q={q} onError={setError} filtered={active > 0} edit={edit} />}
            {current.hash === 'users' && <UsersPage myEmail={me.email} />}
          </>
        )}
        {opts && current.hash !== 'users' && (
          <p className="mid-foot">
            計算式：{opts.formulaStatus}。率の割り方：{RATE_NOTE[rateBase || opts.rateBase]}。通過率は1つ前の段階からの割合（最終面接は1次通過から）。年度は情報登録日で分けています（4月始まり）。
          </p>
        )}
      </main>
    </div>
  );
}
