import type { EChartsOption } from 'echarts';
import { signOut } from 'firebase/auth';
import { useEffect, useMemo, useState } from 'react';
import { api, type Me } from '../api';
import Chart from '../Chart';
import CountUp from '../CountUp';
import { auth } from '../firebase';
import MultiSelect from './MultiSelect';
import { type Detail, emptyFilters, type EntryTrend, type FilterState, type Options, type Progress, type SegRow, type Segments, toQuery } from './types';

const NAVY = '#0B2F6E';
const RED = '#D7141E';
const PIE = ['#1F5FD6', '#8E3FB8', '#14A3B8', '#E0577A', '#9AA3B2'];

const PAGES = ['採用分析', '面接官別分析', '職種別分析', '学生別分析'];
// 画面上部に並べる絞り込み（Looker Studio版と同じ並び）
const FILTER_ORDER = ['entryMonth', 'univGroup', 'school', 'faculty', 'bunri', 'pref', 'gender', 'status', 'firstEntryClass', 'firstEntryRoute', 'hirameki', 'pastAccept', 'devBand'];

const ym = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;
const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(v >= 99.95 || v === 0 ? 0 : 1)}%`);
const md = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;

export default function SelectionDashboard({ me }: { me: Me }) {
  const clients = me.clients.filter((c) => c.dashboard === 'selection');
  const [clientId, setClientId] = useState(clients[0].id);
  const client = clients.find((c) => c.id === clientId)!;
  const [opts, setOpts] = useState<Options>();
  const [f, setF] = useState<FilterState>(emptyFilters);
  const [progress, setProgress] = useState<Progress>();
  const [trend, setTrend] = useState<EntryTrend>();
  const [seg, setSeg] = useState<Segments>();
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');

  useEffect(() => {
    setF(emptyFilters());
    api<Options>(`/api/metrics/options?client=${encodeURIComponent(clientId)}`).then(setOpts).catch((e) => setError(e.message));
  }, [clientId]);

  const q = toQuery(f, clientId);
  useEffect(() => {
    const t = setTimeout(() => {
      api<Progress>(`/api/metrics/progress?${q}`).then(setProgress).catch((e) => setError(e.message));
      api<EntryTrend>(`/api/metrics/entryTrend?${q}`).then(setTrend).catch((e) => setError(e.message));
      api<Segments>(`/api/metrics/segments?${q}`).then(setSeg).catch((e) => setError(e.message));
      api<Detail>(`/api/metrics/detail?${q}`).then(setDetail).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const activeCount = Object.values(f.values).reduce((n, l) => n + l.length, 0) + (f.from || f.to ? 1 : 0) + (f.devMin || f.devMax ? 1 : 0);
  const setDim = (k: string, v: string[]) => setF((s) => ({ ...s, values: { ...s.values, [k]: v } }));

  if (error) return <div className="loading">{error}</div>;

  return (
    <div className="sel">
      <div className="watermark" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i}>{me.email}</span>
        ))}
      </div>

      <header className="sel-top">
        <div className="sel-wrap sel-top-in">
          <div className="sel-brand">
            {clients.length > 1 ? (
              <select aria-label="表示する会社" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="sel-client">{client.name} 様</span>
            )}
            <h1>
              {client.cohortLabel} 採用分析
            </h1>
          </div>
          <div className="sel-meta">
            {opts && <span className="small muted">データ基準日 {opts.asOf.replaceAll('-', '/')}</span>}
            {opts?.sampleData && <span className="pill warn">架空のサンプルデータ</span>}
            <span className="pill">{me.roleLabel}</span>
            <span className="small muted">{me.email}</span>
            <button className="link" onClick={() => signOut(auth)}>
              ログアウト
            </button>
          </div>
        </div>
        <nav className="sel-wrap sel-pages" aria-label="ページ">
          {PAGES.map((p, i) => (
            <button key={p} aria-current={i === 0 ? 'page' : undefined} disabled={i !== 0} title={i === 0 ? '' : '次の段階で作成します'}>
              {p}
              {i !== 0 && <span className="soon">準備中</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="sel-wrap">
        <section className="filters" aria-label="絞り込み">
          <div className="filters-grid">
            {opts &&
              FILTER_ORDER.map((k) => {
                const d = opts.dims.find((x) => x.key === k)!;
                return <MultiSelect key={k} label={d.label} values={d.values} selected={f.values[k] ?? []} onChange={(v) => setDim(k, v)} />;
              })}
            <div className="range">
              <span className="ms-label">エントリー期間</span>
              <div className="range-in">
                <input type="date" aria-label="期間の開始" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
                <span>〜</span>
                <input type="date" aria-label="期間の終了" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
              </div>
            </div>
            <div className="range">
              <span className="ms-label">偏差値</span>
              <div className="range-in">
                <input type="number" inputMode="decimal" step="0.5" aria-label="偏差値の下限" placeholder={opts ? String(opts.deviation.min) : ''} value={f.devMin} onChange={(e) => setF({ ...f, devMin: e.target.value })} />
                <span>〜</span>
                <input type="number" inputMode="decimal" step="0.5" aria-label="偏差値の上限" placeholder={opts ? String(opts.deviation.max) : ''} value={f.devMax} onChange={(e) => setF({ ...f, devMax: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="filters-foot">
            <span className="small muted">{activeCount ? `${activeCount}件の条件で絞り込み中` : 'すべての学生を表示中'}</span>
            {activeCount > 0 && (
              <button className="link" onClick={() => setF(emptyFilters())}>
                条件をすべて解除
              </button>
            )}
          </div>
        </section>

        <Section title="全体進捗" note="各段階の下の％は、1つ前の段階からの通過率">
          <ProgressStrip data={progress} />
        </Section>

        <Section title="エントリー推移">
          <TrendBlock data={trend} />
        </Section>

        <Section title="セグメント分析" note="内定承諾率 ＝ 内定承諾 ÷ 最終-合格">
          <SegmentBlock data={seg} />
        </Section>

        <Section title="詳細分析" note="エントリー月ごとに、その月にエントリーした学生がどこまで進んだかを数えています">
          <DetailBlock data={detail} />
        </Section>

        <p className="foot small muted">
          {opts?.sampleData ? '表示中の数字はすべて架空のサンプルです。' : ''}計算式は「{opts?.formulaStatus ?? '—'}」の段階です。この画面は {me.email} さんに表示しています。転載・再配布はご遠慮ください。
        </p>
      </main>
    </div>
  );
}

function Section(p: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="sec">
      <div className="sec-head">
        <h2>{p.title}</h2>
        {p.note && <span className="small muted">{p.note}</span>}
      </div>
      {p.children}
    </section>
  );
}

function Hidden({ n }: { n: number }) {
  return <div className="hidden-note">対象が{n}人未満のため、数字を表示していません。条件を広げてください。</div>;
}

function ProgressStrip({ data }: { data?: Progress }) {
  if (!data) return <div className="skeleton" style={{ height: 150 }} />;
  if (data.suppressed) return <Hidden n={data.minCellSize} />;
  // 待ち人数は「まだ着いていない段階」の列の下に置く
  const notYetOf: Record<string, string> = {
    seminarBeforeAttend: 'seminarAttended',
    first1BeforeBook: 'first1Booked',
    first1BeforeAttend: 'first1Attended',
    second2BeforeBook: 'second2Booked',
    second2BeforeAttend: 'second2Attended',
    finalBeforeBook: 'finalBooked',
    finalBeforeAttend: 'finalAttended',
    acceptBefore: 'accepted',
  };
  const n = data.stages.length;
  return (
    <div className="strip-scroll">
      <div className="strip" style={{ gridTemplateColumns: `repeat(${n}, minmax(64px, 1fr))` }}>
        {data.stages.map((s, i) => (
          <div key={s.key} className="stage" style={{ animationDelay: `${i * 35}ms` }}>
            <div className="stage-label">{s.label}</div>
            <div className="stage-num">
              <CountUp value={s.count} />
            </div>
            <div className="stage-rate">{s.rateFromPrev === null ? ' ' : pct(s.rateFromPrev)}</div>
          </div>
        ))}
        {data.waiting.map((w) => {
          const col = data.stages.findIndex((s) => s.key === notYetOf[w.key]);
          if (col < 0) return null;
          return (
            <div key={w.key} className={`wait ${w.kind}`} style={{ gridColumn: col + 1, gridRow: 2 }}>
              <div className="wait-label">{w.label}</div>
              <div className="wait-num">{w.count.toLocaleString('ja-JP')}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Delta({ now, before, unit }: { now: number; before: number; unit: string }) {
  const d = now - before;
  return (
    <span className={d >= 0 ? 'up' : 'down'}>
      {d >= 0 ? '+' : ''}
      {d.toLocaleString('ja-JP')}
      {unit}
    </span>
  );
}

function TrendBlock({ data }: { data?: EntryTrend }) {
  const line = useMemo<EChartsOption | null>(() => {
    if (!data || data.suppressed) return null;
    return {
      animationDuration: 900,
      animationEasing: 'cubicOut',
      grid: { left: 44, right: 16, top: 20, bottom: 30 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => `${v}人` },
      xAxis: { type: 'category', data: data.series.map((s) => ym(s.month)), axisTick: { show: false }, axisLine: { lineStyle: { color: '#C9D0DB' } }, axisLabel: { color: '#5B6474', fontSize: 11 } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: '#EEF1F5' } }, axisLabel: { color: '#5B6474', fontSize: 11 } },
      series: [
        {
          type: 'line',
          name: 'エントリー数',
          data: data.series.map((s) => s.entries),
          smooth: 0.25,
          symbolSize: 7,
          lineStyle: { width: 3, color: NAVY },
          itemStyle: { color: NAVY },
          areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(11,47,110,0.22)' }, { offset: 1, color: 'rgba(11,47,110,0)' }] } },
          label: { show: true, position: 'top', color: NAVY, fontWeight: 600, fontSize: 11 },
        },
      ],
    };
  }, [data]);
  const pie = useMemo<EChartsOption | null>(() => {
    if (!data || data.suppressed) return null;
    const total = data.breakdown.reduce((n, b) => n + (b.count ?? 0), 0);
    return {
      animationDuration: 900,
      tooltip: { trigger: 'item', valueFormatter: (v) => `${v}人` },
      color: PIE,
      legend: { orient: 'vertical', right: 0, top: 'middle', icon: 'circle', textStyle: { color: '#172033', fontSize: 12 } },
      series: [
        {
          type: 'pie',
          radius: ['42%', '72%'],
          center: ['36%', '50%'],
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
          label: { show: true, formatter: (p: any) => (p.percent >= 5 ? `${p.percent.toFixed(1)}%` : ''), color: '#fff', position: 'inside', fontWeight: 700, fontSize: 12 },
          data: data.breakdown.filter((b) => b.count !== null).map((b) => ({ name: b.name, value: b.count! })),
        },
      ],
      graphic: [{ type: 'text', left: '36%', top: 'middle', style: { text: `${total}人`, fill: '#172033', fontSize: 15, fontWeight: 700, align: 'center' } } as any],
    };
  }, [data]);

  if (!data) return <div className="skeleton" style={{ height: 320 }} />;
  if (data.suppressed) return <Hidden n={data.minCellSize} />;
  return (
    <div className="trend">
      <div className="card trend-main">
        <div className="trend-kpis">
          <div className="mini">
            <div className="small muted">今月（{ym(data.thisMonth.month)}）のエントリー</div>
            <div className="mini-num">
              <CountUp value={data.thisMonth.entries} />
              <span className="unit">人</span>
            </div>
            <div className="small">
              前月 {data.thisMonth.prev}人から <Delta now={data.thisMonth.entries} before={data.thisMonth.prev} unit="人" />
            </div>
          </div>
          <div className="mini">
            <div className="small muted">直近30日（{md(data.asOf)}まで）</div>
            <div className="mini-num">
              <CountUp value={data.last30.entries} />
              <span className="unit">人</span>
            </div>
            <div className="small">
              その前の30日 {data.last30.prior}人から <Delta now={data.last30.entries} before={data.last30.prior} unit="人" />
            </div>
          </div>
        </div>
        {line && <Chart option={line} height={260} label="月ごとのエントリー数" />}
      </div>
      <div className="card">
        <div className="card-title">エントリー内訳（初回エントリー分類）</div>
        {pie && <Chart option={pie} height={300} label="初回エントリー分類ごとのエントリー数" />}
      </div>
    </div>
  );
}

function heat(v: number, max: number, hue: 'navy' | 'teal' | 'violet') {
  const a = max > 0 ? 0.08 + (v / max) * 0.75 : 0.08;
  const rgb = hue === 'navy' ? '11,95,190' : hue === 'teal' ? '20,163,184' : '142,63,184';
  return { background: `rgba(${rgb},${a.toFixed(2)})`, color: a > 0.5 ? '#fff' : '#172033' };
}

function SegmentBlock({ data }: { data?: Segments }) {
  if (!data) return <div className="skeleton" style={{ height: 260 }} />;
  if (data.suppressed) return <Hidden n={data.minCellSize} />;
  const table = (title: string, rows: SegRow[], nameOf: (s: string) => string) => {
    const max = (k: string) => Math.max(0, ...rows.map((r) => (r.suppressed ? 0 : r.counts[k])));
    const maxRate = Math.max(0, ...rows.map((r) => (r.suppressed ? 0 : (r.acceptRate ?? 0))));
    return (
      <div className="card tbl-wrap">
        <table className="dt">
          <thead>
            <tr>
              <th>{title}</th>
              {data.columns.map((c) => (
                <th key={c.key} className="num">
                  {c.label}
                </th>
              ))}
              <th className="num">内定承諾率</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">{nameOf(r.name)}</th>
                {r.suppressed ? (
                  <td colSpan={data.columns.length + 1} className="muted small">
                    少人数のため非表示
                  </td>
                ) : (
                  <>
                    {data.columns.map((c, i) => (
                      <td key={c.key} className="num heat" style={heat(r.counts[c.key], max(c.key), i % 2 ? 'teal' : 'navy')}>
                        {r.counts[c.key].toLocaleString('ja-JP')}
                      </td>
                    ))}
                    <td className="num heat" style={r.acceptRate === null ? {} : heat(r.acceptRate, maxRate, 'violet')}>
                      {pct(r.acceptRate)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  return (
    <div className="seg2">
      {table('エントリー月', data.byMonth, ym)}
      {table('初回エントリー分類', data.byClass, (s) => s)}
    </div>
  );
}

function DetailBlock({ data }: { data?: Detail }) {
  if (!data) return <div className="skeleton" style={{ height: 300 }} />;
  if (data.suppressed) return <Hidden n={data.minCellSize} />;
  const rows = [...data.rows, data.total];
  const name = (s: string) => (s === '総計' ? s : ym(s));
  return (
    <div className="detail">
      {(['counts', 'rates'] as const).map((kind) => (
        <div key={kind} className="card tbl-wrap">
          <div className="card-title">{kind === 'counts' ? '段階ごとの人数' : '1つ前の段階からの通過率'}</div>
          <table className="dt dense">
            <thead>
              <tr>
                <th>エントリー月</th>
                {data.stages.map((s, i) => (kind === 'rates' && i === 0 ? null : <th key={s.key} className="num">{s.label}</th>))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className={r.name === '総計' ? 'total' : ''}>
                  <th scope="row">{name(r.name)}</th>
                  {r.suppressed ? (
                    <td colSpan={data.stages.length} className="muted small">
                      少人数のため非表示
                    </td>
                  ) : (
                    r.counts.map((c, i) =>
                      kind === 'counts' ? (
                        <td key={i} className="num">
                          {c.toLocaleString('ja-JP')}
                        </td>
                      ) : i === 0 ? null : (
                        <td key={i} className={`num${r.rates[i] !== null && r.rates[i]! < 50 ? ' low' : ''}`}>
                          {pct(r.rates[i])}
                        </td>
                      ),
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

