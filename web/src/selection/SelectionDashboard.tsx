import { signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { auth } from '../firebase';
import MultiSelect from './MultiSelect';
import { InterviewerPage, JobTypePage, RecruitPage, StudentPage } from './pages';
import RangeSlider from './RangeSlider';
import { emptyFilters, type FilterState, type Options, toQuery } from './types';

const PAGES = [
  { hash: 'recruit', label: '採用分析', metric: 'progress' },
  { hash: 'interviewers', label: '面接官別分析', metric: 'interviewers' },
  { hash: 'jobs', label: '職種別分析', metric: 'jobTypes' },
  { hash: 'students', label: '学生別分析', metric: 'studentBands' },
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

  const pages = PAGES.filter((p) => me.metrics.includes(p.metric));
  const current = pages.find((p) => p.hash === page) ? page : 'recruit';
  const q = toQuery(f, clientId);
  const activeCount = Object.values(f.values).reduce((n, l) => n + l.length, 0) + (f.from || f.to ? 1 : 0) + (f.devMin || f.devMax ? 1 : 0);
  const setDim = (k: string, v: string[]) => setF((s) => ({ ...s, values: { ...s.values, [k]: v } }));
  const dim = (k: string) => opts?.dims.find((d) => d.key === k);
  const title = PAGES.find((p) => p.hash === current)!.label;

  return (
    <div className="sel">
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

        <section className="filters" aria-label="絞り込み">
          <div className="filters-grid">
            {FILTER_ORDER.map((k) => {
              const d = dim(k);
              return d ? (
                <MultiSelect key={k} label={d.label} values={d.values} selected={f.values[k] ?? []} onChange={(v) => setDim(k, v)} />
              ) : (
                <div key={k} className="ms-btn ghost" />
              );
            })}
            {dim('dev52') ? (
              <MultiSelect label="偏差値区分" values={dim('dev52')!.values} selected={f.values.dev52 ?? []} onChange={(v) => setDim('dev52', v)} />
            ) : (
              <div className="ms-btn ghost" />
            )}
            <div className="range wide">
              <span className="ms-label">期間（エントリー日）</span>
              <div className="range-in">
                <input type="date" aria-label="期間の開始" min={opts?.entryRange.from} max={opts?.entryRange.to} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
                <span>〜</span>
                <input type="date" aria-label="期間の終了" min={opts?.entryRange.from} max={opts?.entryRange.to} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
              </div>
            </div>
            <div className="wide">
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
          </div>
          <div className="filters-foot">
            <span>{activeCount ? `${activeCount}件の条件で絞り込み中` : 'すべての学生を表示中'}</span>
            <button className="link" style={{ visibility: activeCount ? 'visible' : 'hidden' }} onClick={() => setF(emptyFilters())}>
              条件をすべて解除
            </button>
          </div>
        </section>

        <main key={current}>
          {current === 'recruit' && <RecruitPage q={q} onError={setError} />}
          {current === 'interviewers' && <InterviewerPage q={q} onError={setError} />}
          {current === 'jobs' && <JobTypePage q={q} onError={setError} />}
          {current === 'students' && <StudentPage q={q} onError={setError} />}
        </main>

        <footer className="foot">
          {opts?.sampleData ? '表示中の数字はすべて架空のサンプルです。' : ''}計算式は「{opts?.formulaStatus ?? '—'}」の段階です。転載・再配布はご遠慮ください。
        </footer>
      </div>
    </div>
  );
}
