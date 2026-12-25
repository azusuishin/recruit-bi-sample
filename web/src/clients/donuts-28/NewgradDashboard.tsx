/**
 * DONUTS様 28卒新卒の画面。見た目は「新卒採用BI デモ（デザイン刷新）」にそろえる（白・グレーを地に、青と青緑は要所だけ）。
 * ゼネテック様・中途の画面とは部品の見た目を分けるため、色や余白は ng.css（.ng の中だけ）に書く。
 */
import { signOut } from 'firebase/auth';
import { useEffect, useMemo, useState } from 'react';
import type { Me } from '../../api';
import { auth } from '../../firebase';
import FlowPatterns from '../../flow/FlowPatterns';
import MultiSelect from '../../selection/MultiSelect';
import PeriodPicker from '../../selection/PeriodPicker';
import UsersPage from '../../selection/UsersPage';
import { JobsPage, MonthlyPage, OverviewPage, PersonsPage, RoutesPage, StudentsPage } from './pages';
import { useMetric } from './parts';
import type { Kind, NgOptions, RateMode } from './types';
import './ng.css';

const PAGES = [
  { hash: 'status', label: '選考状況', metric: 'ngOverview' },
  { hash: 'monthly', label: '歩留まり・時期別', metric: 'ngMonthly' },
  { hash: 'routes', label: '経路別', metric: 'ngRoutes' },
  { hash: 'jobs', label: '職種別', metric: 'ngJobs' },
  { hash: 'students', label: '学生別', metric: 'ngStudents' },
  { hash: 'persons', label: '面接官別', metric: 'ngPerson' },
  { hash: 'flow', label: '選考フローのパターン', metric: 'ngFlow' },
  { hash: 'users', label: 'ユーザー管理', metric: '' },
] as const;
type PageHash = (typeof PAGES)[number]['hash'];
const readHash = (): PageHash => PAGES.find((p) => `#${p.hash}` === window.location.hash)?.hash ?? 'status';

const KINDS: { key: Kind; label: string }[] = [
  { key: 'main', label: '本選考' },
  { key: 'intern', label: 'インターン' },
  { key: 'all', label: '合算' },
];
const MODES: { key: RateMode; label: string }[] = [
  { key: 'settled', label: '結果が出た人だけ（段階ごと）' },
  { key: 'closed', label: '選考中の人をまるごと除く' },
  { key: 'all', label: '全員（選考中も含む）' },
];

export default function NewgradDashboard({ me }: { me: Me }) {
  const client = me.clients.find((c) => c.dashboard === 'newgrad')!;
  const [page, setPage] = useState<PageHash>(readHash);
  const [kind, setKind] = useState<Kind>('main');
  const [mode, setMode] = useState<RateMode>();
  const [values, setValues] = useState<Record<string, string[]>>({});
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const id = encodeURIComponent(client.id);
  const opts = useMetric<NgOptions>('ngOptions', `client=${id}&kind=${kind}`, setError);

  useEffect(() => {
    const on = () => setPage(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const pages = PAGES.filter((p) => (p.hash === 'users' ? !!me.canManageUsers : me.metrics.includes(p.metric)));
  const current = pages.find((p) => p.hash === page) ?? pages[0];
  const analysis = current.hash !== 'users';
  const staged = analysis && current.hash !== 'flow' && current.hash !== 'persons';

  // 開いているまとまりは細かい段階をすべて、閉じているまとまりは主な段階だけを出す
  const stages = useMemo(() => opts?.stages.filter((s) => open.has(s.phase) || opts.mainStages.includes(s.key)).map((s) => s.key) ?? [], [opts, open]);
  const base = useMemo(() => {
    const u = new URLSearchParams({ client: client.id, kind });
    for (const [k, l] of Object.entries(values)) for (const v of l) u.append(k, v);
    if (period.from) u.set('from', period.from);
    if (period.to) u.set('to', period.to);
    return u.toString();
  }, [client.id, kind, values, period]);
  const q = `${base}&mode=${mode ?? opts?.mode ?? 'settled'}${stages.map((s) => `&stages=${s}`).join('')}`;

  const canOpen = (phase: string) => !!opts?.stages.some((s) => s.phase === phase && !opts.mainStages.includes(s.key));
  const toggle = (phase: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(phase)) n.add(phase);
      return n;
    });
  const openable = opts?.phases.filter((p) => canOpen(p.key)) ?? [];
  const allOpen = openable.length > 0 && openable.every((p) => open.has(p.key));
  const filtered = Object.values(values).some((l) => l.length) || !!period.from || !!period.to;

  return (
    <div className="sel ng">
      <aside className="side" aria-label="ページ">
        <div className="side-brand">
          <div className="side-client">{client.name}</div>
          <div className="side-cohort">{client.cohortLabel} 採用分析</div>
        </div>
        <nav>
          {pages.map((p) => (
            <a key={p.hash} href={`#${p.hash}`} aria-current={p === current ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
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
          <h1>{current.label}</h1>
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

        {analysis && (
          <div className="ng-card ng-controls">
            <div className="ng-row">
              <div className="ng-seg" role="group" aria-label="本選考とインターンの見方">
                {KINDS.map((k) => (
                  <button
                    key={k.key}
                    aria-pressed={kind === k.key}
                    onClick={() => {
                      setKind(k.key);
                      setValues({});
                    }}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              {staged && (
                <>
                  <label className="ng-mode">
                    率の母数
                    <select value={mode ?? opts?.mode ?? 'settled'} onChange={(e) => setMode(e.target.value as RateMode)}>
                      {MODES.map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="ng-open" role="group" aria-label="細かい段階まで出すまとまり">
                    細かい段階
                    {openable.map((p) => (
                      <button key={p.key} aria-pressed={open.has(p.key)} onClick={() => toggle(p.key)}>
                        {p.label}
                      </button>
                    ))}
                    <button className="all" onClick={() => setOpen(allOpen ? new Set() : new Set(openable.map((p) => p.key)))}>
                      {allOpen ? 'すべて閉じる' : 'すべて開く'}
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="ng-filters">
              {(opts?.dims ?? []).map((d) => (
                <MultiSelect key={d.key} label={d.label} values={d.values} selected={values[d.key] ?? []} onChange={(v) => setValues((s) => ({ ...s, [d.key]: v }))} />
              ))}
              <PeriodPicker from={period.from} to={period.to} min={opts?.entryRange.from} max={opts?.entryRange.to} onChange={(from, to) => setPeriod({ from, to })} />
              <button
                className="clear-btn"
                disabled={!filtered}
                onClick={() => {
                  setValues({});
                  setPeriod({ from: '', to: '' });
                }}
              >
                リセット
              </button>
            </div>
          </div>
        )}

        <main key={current.hash}>
          {opts && current.hash === 'status' && <OverviewPage q={q} opts={opts} onError={setError} open={open} canOpen={canOpen} onToggle={toggle} />}
          {opts && current.hash === 'monthly' && <MonthlyPage q={q} opts={opts} onError={setError} />}
          {opts && current.hash === 'routes' && <RoutesPage q={q} opts={opts} onError={setError} />}
          {opts && current.hash === 'jobs' && <JobsPage q={q} opts={opts} onError={setError} />}
          {opts && current.hash === 'students' && <StudentsPage q={q} opts={opts} onError={setError} />}
          {opts && current.hash === 'persons' && <PersonsPage q={base} opts={opts} onError={setError} />}
          {current.hash === 'flow' && (
            <div className="ng-sec">
              <FlowPatterns metric="ngFlow" q={base} clientId={client.id} canEdit={!!me.canEditSettings} onError={setError} tone="sel" />
            </div>
          )}
          {current.hash === 'users' && <UsersPage myEmail={me.email} />}
        </main>
      </div>
    </div>
  );
}
