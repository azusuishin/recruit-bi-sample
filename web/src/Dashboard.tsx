import type { EChartsOption } from 'echarts';
import { signOut } from 'firebase/auth';
import { useEffect, useMemo, useState } from 'react';
import { api, type Funnel, type Leadtime, type Me, type Media, type Summary } from './api';
import Chart from './Chart';
import CountUp from './CountUp';
import { auth } from './firebase';

const ACCENT = '#2563EB';
const WARN = '#C2410C';
const INK = '#172033';
const MUTED = '#5B6474';

type Tab = 'funnel' | 'media' | 'leadtime';
const TABS: { key: Tab; label: string }[] = [
  { key: 'funnel', label: '選考の歩留まり' },
  { key: 'media', label: '媒体別の母集団' },
  { key: 'leadtime', label: '選考にかかる日数' },
];

const monthLabel = (m: string) => `${Number(m.slice(5))}月`;
const signed = (n: number | null, unit: string) => (n === null ? '—' : `${n >= 0 ? '+' : ''}${n}${unit}`);

export default function Dashboard() {
  const [me, setMe] = useState<Me>();
  const [clientId, setClientId] = useState('');
  const [month, setMonth] = useState('');
  const [tab, setTab] = useState<Tab>('funnel');
  const [summary, setSummary] = useState<Summary>();
  const [chart, setChart] = useState<Funnel | Media | Leadtime>();
  const [error, setError] = useState('');

  useEffect(() => {
    api<Me>('/api/me')
      .then((m) => {
        setMe(m);
        const c = m.clients[0];
        if (c) {
          setClientId(c.id);
          setMonth(c.months[c.months.length - 1]);
        }
      })
      .catch((e) => setError(e.message));
  }, []);

  const client = me?.clients.find((c) => c.id === clientId);
  const q = `month=${month}&client=${clientId}`;

  useEffect(() => {
    if (!month || !clientId) return;
    api<Summary>(`/api/metrics/summary?${q}`).then(setSummary).catch((e) => setError(e.message));
  }, [q]);

  useEffect(() => {
    if (!month || !clientId) return;
    setChart(undefined);
    api<Funnel | Media | Leadtime>(`/api/metrics/${tab}?${q}`).then(setChart).catch((e) => setError(e.message));
  }, [q, tab]);

  const finding = useMemo(() => {
    if (!summary) return '';
    const m = monthLabel(summary.month);
    const goal =
      summary.accepted >= summary.target
        ? `承諾${summary.accepted}人で、目標${summary.target}人を達成しました。`
        : `承諾${summary.accepted}人で、目標${summary.target}人に${summary.target - summary.accepted}人届いていません。`;
    const worst =
      summary.worstStage && summary.worstStageDiffPt !== null
        ? `前月から最も下がったのは「${summary.worstStage}」の通過率（${summary.worstStageDiffPt}pt）です。`
        : '';
    return `${m}は${goal}${worst}`;
  }, [summary]);

  if (error) return <div className="loading">{error}</div>;
  if (!me || !client) return <div className="loading">読み込み中…</div>;

  return (
    <div className="page">
      <div className="watermark" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i}>{me.email}</span>
        ))}
      </div>

      <header className="topbar">
        <div className="wrap topbar-in">
          <div className="brand">
            <div className="logo" aria-hidden="true">{client.name.slice(-1)}</div>
            <div>
              {me.clients.length > 1 ? (
                <select aria-label="表示する会社" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  {me.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="muted small">{client.name} 様</div>
              )}
              <div className="title">採用ダッシュボード</div>
            </div>
          </div>
          <div className="controls">
            <div className="seg" role="group" aria-label="対象月">
              {client.months.map((m) => (
                <button key={m} aria-pressed={m === month} onClick={() => setMonth(m)}>
                  {monthLabel(m)}
                </button>
              ))}
            </div>
            <div className="viewer">
              <span className="badge">{me.roleLabel}</span>
              <span className="small muted">{me.email}</span>
              <button className="link" onClick={() => signOut(auth)}>
                ログアウト
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="wrap">
        {summary && (
          <>
            <p className="finding">{finding}</p>
            <section className="kpis" aria-label="主な数字">
              <Kpi label="応募数" value={summary.applicants} unit="人" sub={`前月比 ${signed(summary.applicantsDiff, '人')}`} bad={(summary.applicantsDiff ?? 0) < 0} />
              <Kpi label="内定数" value={summary.offers} unit="人" sub={`前月比 ${signed(summary.offersDiff, '人')}`} bad={(summary.offersDiff ?? 0) < 0} />
              <Kpi
                label={`承諾数（目標${summary.target}人）`}
                value={summary.accepted}
                unit="人"
                sub={summary.accepted >= summary.target ? '目標を達成' : `目標まで あと${summary.target - summary.accepted}人`}
                bad={summary.accepted < summary.target}
                progress={Math.min(1, summary.accepted / summary.target)}
              />
              <Kpi
                label="応募から承諾までの日数"
                value={summary.applyToAcceptDays}
                unit="日"
                sub={`中央値・前月比 ${signed(summary.applyToAcceptDiff, '日')}`}
                bad={(summary.applyToAcceptDiff ?? 0) > 0}
              />
            </section>
          </>
        )}

        <section className="panel">
          <div className="tabs" role="tablist">
            {TABS.filter((t) => me.metrics.includes(t.key)).map((t) => (
              <button key={t.key} role="tab" aria-selected={t.key === tab} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="panel-body">
            {!chart && <div className="skeleton" />}
            {chart && tab === 'funnel' && 'stages' in chart && <FunnelView data={chart} />}
            {chart && tab === 'media' && 'rows' in chart && <MediaView data={chart} />}
            {chart && tab === 'leadtime' && 'steps' in chart && <LeadView data={chart} />}
          </div>
        </section>

        <p className="foot small muted">
          表示中の数字はすべてサンプルです。この画面は {me.email} さんに表示しています。転載・再配布はご遠慮ください。
        </p>
      </main>
    </div>
  );
}

function Kpi(p: { label: string; value: number; unit: string; sub: string; bad: boolean; progress?: number }) {
  return (
    <div className="kpi">
      <div className="small muted">{p.label}</div>
      <div className="kpi-value">
        <CountUp value={p.value} />
        <span className="unit">{p.unit}</span>
      </div>
      {p.progress !== undefined && (
        <div className="bar" aria-hidden="true">
          <div style={{ width: `${p.progress * 100}%`, background: p.bad ? WARN : ACCENT }} />
        </div>
      )}
      <div className="small" style={{ color: p.bad ? WARN : '#15803D' }}>
        {p.sub}
      </div>
    </div>
  );
}

const baseAnim = { animationDuration: 900, animationEasing: 'cubicOut' as const, animationDurationUpdate: 700 };

function FunnelView({ data }: { data: Funnel }) {
  const names = data.stages.map((s) => s.name).reverse();
  const option: EChartsOption = {
    ...baseAnim,
    grid: { left: 110, right: 70, top: 10, bottom: 10 },
    xAxis: { type: 'value', show: false },
    yAxis: { type: 'category', data: names, axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: INK, fontSize: 13 } },
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'bar',
        barWidth: 26,
        data: [...data.stages].reverse().map((s) => ({
          value: s.count,
          itemStyle: { color: s.name === data.worstStage ? WARN : ACCENT, borderRadius: [0, 6, 6, 0] },
        })),
        label: { show: true, position: 'right', formatter: '{c}人', color: INK, fontWeight: 600 },
        animationDelay: (i: number) => (names.length - i) * 90,
      },
    ],
  };
  return (
    <div className="split">
      <Chart option={option} label="選考段階ごとの人数" />
      <table className="tbl">
        <thead>
          <tr>
            <th>段階</th>
            <th className="num">通過率</th>
            <th className="num">前月比</th>
          </tr>
        </thead>
        <tbody>
          {data.stages.slice(1).map((s) => (
            <tr key={s.name} className={s.name === data.worstStage ? 'hot' : ''}>
              <td>
                {s.name}
                {s.name === data.worstStage && <span className="tag">最も悪化</span>}
              </td>
              <td className="num">{s.passRate}%</td>
              <td className="num" style={{ color: (s.diffPt ?? 0) < 0 ? WARN : '#15803D' }}>
                {signed(s.diffPt, 'pt')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MediaView({ data }: { data: Media }) {
  const rows = data.rows;
  const option: EChartsOption = {
    ...baseAnim,
    grid: { left: 100, right: 60, top: 10, bottom: 10 },
    xAxis: { type: 'value', show: false },
    yAxis: { type: 'category', data: rows.map((r) => r.name).reverse(), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: INK } },
    series: [
      {
        type: 'bar',
        barWidth: 24,
        data: [...rows].reverse().map((r) => ({ value: r.applicants ?? 0, itemStyle: { color: r.suppressed ? '#CBD2DC' : ACCENT, borderRadius: [0, 6, 6, 0] } })),
        label: { show: true, position: 'right', formatter: (p: any) => (rows[rows.length - 1 - p.dataIndex].suppressed ? '非表示' : `${p.value}人`), color: INK },
        animationDelay: (i: number) => i * 90,
      },
    ],
  };
  return (
    <div className="split">
      <Chart option={option} height={300} label="媒体ごとの応募数" />
      <div>
        <table className="tbl">
          <thead>
            <tr>
              <th>媒体</th>
              <th className="num">応募</th>
              <th className="num">承諾</th>
              {data.costVisible && <th className="num">費用</th>}
              {data.costVisible && <th className="num">採用単価</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td className="num">{r.suppressed ? '—' : `${r.applicants}人`}</td>
                <td className="num">{r.suppressed ? '—' : `${r.hires}人`}</td>
                {data.costVisible && <td className="num">{r.costManYen === undefined ? '—' : `${r.costManYen}万円`}</td>}
                {data.costVisible && <td className="num">{r.costPerHireManYen === undefined ? '—' : `${r.costPerHireManYen}万円`}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!data.costVisible && <p className="note small">この権限では、媒体の費用と採用単価は表示されません。</p>}
        {rows.some((r) => r.suppressed) && (
          <p className="note small">応募が{data.minCellSize}人未満の媒体は、個人が推測されないよう数字を表示していません。</p>
        )}
      </div>
    </div>
  );
}

function LeadView({ data }: { data: Leadtime }) {
  let worst = -1;
  let worstD = 0;
  data.steps.forEach((s, i) => {
    if ((s.diffDays ?? 0) > worstD) {
      worstD = s.diffDays ?? 0;
      worst = i;
    }
  });
  const option: EChartsOption = {
    ...baseAnim,
    grid: { left: 120, right: 90, top: 10, bottom: 10 },
    xAxis: { type: 'value', show: false, max: 14 },
    yAxis: { type: 'category', data: data.steps.map((s) => s.name).reverse(), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: INK } },
    series: [
      {
        type: 'bar',
        barWidth: 22,
        data: [...data.steps].reverse().map((s, i) => ({
          value: s.days,
          itemStyle: { color: data.steps.length - 1 - i === worst ? WARN : ACCENT, borderRadius: [0, 6, 6, 0] },
        })),
        label: {
          show: true,
          position: 'right',
          color: INK,
          formatter: (p: any) => {
            const s = data.steps[data.steps.length - 1 - p.dataIndex];
            return `${s.days}日（${signed(s.diffDays, '日')}）`;
          },
        },
        animationDelay: (i: number) => i * 90,
      },
    ],
  };
  return (
    <div>
      <p className="small muted">段階と段階の間の日数（中央値）。橙色は前月から最も延びた区間です。</p>
      <Chart option={option} height={300} label="選考段階の間の日数" />
    </div>
  );
}
