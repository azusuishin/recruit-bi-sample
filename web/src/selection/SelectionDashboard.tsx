import { signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Features, type Me } from '../api';
import { auth } from '../firebase';
import FeaturePanel, { FeatureBadge } from '../features/FeaturePanel';
import FlowPatterns from '../flow/FlowPatterns';
import MultiSelect from './MultiSelect';
import PeriodPicker from './PeriodPicker';
import { InterviewerPage, JobTypePage, RecruitPage, StudentPage } from './pages';
import RangeSlider from './RangeSlider';
import UsersPage from './UsersPage';
import { emptyFilters, type FilterState, type Options, toQuery } from './types';

const PAGES = [
  { hash: 'recruit', label: '採用分析', metric: 'progress' },
  { hash: 'interviewers', label: '面接官別分析', metric: 'interviewers' },
  { hash: 'jobs', label: '職種別分析', metric: 'jobTypes' },
  { hash: 'students', label: '学生別分析', metric: 'studentBands' },
  { hash: 'flow', label: '選考フロー', metric: 'flowPatterns' },
  { hash: 'users', label: 'ユーザー管理', metric: '' },
] as const;
type PageHash = (typeof PAGES)[number]['hash'];

// 画面上部に並べる絞り込み（元のBIと同じ並び。姓名・IDは個人を特定できるため置かない）
const FILTER_ORDER = ['entryMonth', 'univGroup', 'school', 'faculty', 'bunri', 'pref', 'gender', 'status', 'selectionState', 'firstEntryClass', 'firstEntryRoute', 'hirameki', 'pastAccept'];

const readHash = (): PageHash => {
  const h = window.location.hash.replace('#', '');
  return (PAGES.find((p) => p.hash === h)?.hash ?? 'recruit') as PageHash;
};

export default function SelectionDashboard({ me }: { me: Me }) {
  const clients = me.clients.filter((c) => c.dashboard === 'selection');
  const [clientId, setClientId] = useState(clients[0].id);
  const client = clients.find((c) => c.id === clientId)!;
  const [opts, setOpts] = useState<Options>();
  const [f, setF] = useState<FilterState>(emptyFilters);
  const [page, setPage] = useState<PageHash>(readHash);
  const [error, setError] = useState('');

  useEffect(() => {
    const on = () => setPage(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    setF(emptyFilters());
    setOpts(undefined);
    api<Options>(`/api/metrics/options?client=${encodeURIComponent(clientId)}`).then(setOpts).catch((e) => setError(e.message));
  }, [clientId]);

  // 機能の範囲とオプション（画面で変えたら、読み直さずにすぐ反映する）
  const [featSaved, setFeatSaved] = useState<Record<string, Features>>({});
  const [featOpen, setFeatOpen] = useState(false);
  const features = featSaved[clientId] ?? client.features;
  const deviation = features.options.includes('deviation');
  // 学生別分析（偏差値帯）は、オプション「偏差値」を使う会社だけ
  const pageAllowed = (hash: string) => hash !== 'students' || deviation;
  const pages = PAGES.filter((p) => (p.hash === 'users' ? !!me.canManageUsers : me.metrics.includes(p.metric) && pageAllowed(p.hash)));
  const current = pages.find((p) => p.hash === page) ? page : 'recruit';
  const q = toQuery(f, clientId);
  const activeCount = Object.values(f.values).reduce((n, l) => n + l.length, 0) + (f.from || f.to ? 1 : 0) + (f.devMin || f.devMax ? 1 : 0);
  const setDim = (k: string, v: string[]) => setF((s) => ({ ...s, values: { ...s.values, [k]: v } }));
  const dim = (k: string) => opts?.dims.find((d) => d.key === k);
  const title = PAGES.find((p) => p.hash === current)!.label;

  return (
    <div className="sel">
      {featOpen && (
        <FeaturePanel
          clientId={clientId}
          clientName={client.name.replace(/（サンプル）$/, '') + '様'}
          features={features}
          catalog={me.featureCatalog}
          tabsFor={(f) => PAGES.filter((p) => p.hash !== 'users' && (p.hash !== 'students' || f.options.includes('deviation'))).map((p) => p.label)}
          onClose={() => setFeatOpen(false)}
          onSaved={(f) => {
            setFeatSaved((m) => ({ ...m, [clientId]: f }));
            setFeatOpen(false);
          }}
        />
      )}
      <aside className="side" aria-label="ページ">
        <div className="side-brand">
          <div className="side-client">{client.name}</div>
          <div className="side-cohort">{client.cohortLabel} 採用分析</div>
        </div>
        <nav>
          {pages.map((p) => (
            <a key={p.hash} href={`#${p.hash}`} aria-current={p.hash === current ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
        <div className="side-feat">
          <FeatureBadge features={features} catalog={me.featureCatalog} tone="light" onClick={me.canEditSettings ? () => setFeatOpen(true) : undefined} />
        </div>
        <div className="side-foot">
          <div className="side-user" title={me.email}>
            {me.email}
          </div>
          <div className="side-row">
            <span className="pill">{me.roleLabel}</span>
            <button className="link" onClick={() => signOut(auth)}>
              ログアウト
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="head">
          <div className="head-left">
            {clients.length > 1 && (
              <select className="client-select" aria-label="表示する会社" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <h1>{title}</h1>
          </div>
          <div className="head-right">
            {opts?.sampleData && <span className="pill warn">架空のサンプルデータ</span>}
            <span className="asof">データ基準日 {opts ? opts.asOf.replaceAll('-', '/') : '—'}</span>
          </div>
        </header>

        {error && (
          <div className="error-bar" role="alert">
            {error}
          </div>
        )}

        {current !== 'users' && (
        <section className="filters" aria-label="絞り込み">
          <div className="filters-grid">
            {FILTER_ORDER.filter((k) => k !== 'univGroup' || deviation).map((k) => {
              const d = dim(k);
              return d ? (
                <MultiSelect key={k} label={d.label} values={d.values} selected={f.values[k] ?? []} onChange={(v) => setDim(k, v)} />
              ) : (
                <div key={k} className="ms-btn ghost" />
              );
            })}
            {!deviation ? null : dim('dev52') ? (
              <MultiSelect label="偏差値区分" values={dim('dev52')!.values} selected={f.values.dev52 ?? []} onChange={(v) => setDim('dev52', v)} />
            ) : (
              <div className="ms-btn ghost" />
            )}
            <PeriodPicker
              from={f.from}
              to={f.to}
              min={opts?.entryRange.from}
              max={opts?.entryRange.to}
              onChange={(from, to) => setF((st) => ({ ...st, from, to }))}
            />
            <div className="span2" hidden={!deviation}>
              {opts ? (
                <RangeSlider
                  label="偏差値"
                  min={opts.deviation.min}
                  max={opts.deviation.max}
                  value={[f.devMin, f.devMax]}
                  onChange={([a, b]) => setF((s) => ({ ...s, devMin: a, devMax: b }))}
                />
              ) : (
                <div className="range-slider" />
              )}
            </div>
            <button type="button" className="clear-btn" disabled={!activeCount} onClick={() => setF(emptyFilters())}>
              {activeCount ? `解除（${activeCount}）` : 'リセット'}
            </button>
          </div>
        </section>
        )}

        <main key={current}>
          {current === 'recruit' && (
            <RecruitPage
              q={q}
              onError={setError}
              plan={{ kpi: features.range !== 'ats' && me.metrics.includes('selTarget'), budget: features.range === 'budget' && me.metrics.includes('selBudget') }}
            />
          )}
          {current === 'interviewers' && <InterviewerPage q={q} onError={setError} />}
          {current === 'jobs' && <JobTypePage q={q} onError={setError} />}
          {current === 'students' && <StudentPage q={q} onError={setError} />}
          {current === 'flow' && <FlowPatterns metric="flowPatterns" q={q} clientId={clientId} canEdit={!!me.canEditSettings} onError={setError} tone="sel" />}
          {current === 'users' && <UsersPage myEmail={me.email} />}
        </main>

      </div>
    </div>
  );
}
