import type { EChartsOption } from 'echarts';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import Chart from '../Chart';
import CountUp from '../CountUp';
import { CountTable, FunnelStrip, GroupStrips, heat, Hidden, md, num, pct, Section, Skeleton, ym } from './parts';
import type { Detail, EntryTrend, Interviewers, JobTypes, Progress, SegRow, Segments, StudentBands } from './types';

const NAVY = '#0B2F6E';
const PIE = ['#1F5FD6', '#8E3FB8', '#14A3B8', '#E0577A', '#9AA3B2', '#F2A541'];

/** 指標1つ分を取ってくる。条件が変わったら取り直す（前の数字は残したまま差し替える） */
function useMetric<T>(metric: string, q: string, onError: (m: string) => void): T | undefined {
  const [data, setData] = useState<T>();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api<T>(`/api/metrics/${metric}?${q}`)
        .then((d) => alive && setData(d))
        .catch((e) => alive && onError(e.message));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [metric, q]);
  return data;
}

type PageProps = { q: string; onError: (m: string) => void };

/* ---------- 採用分析 ---------- */
export function RecruitPage({ q, onError }: PageProps) {
  const progress = useMetric<Progress>('progress', q, onError);
  const trend = useMetric<EntryTrend>('entryTrend', q, onError);
  const seg = useMetric<Segments>('segments', q, onError);
  const detail = useMetric<Detail>('detail', q, onError);
  return (
    <>
      <Section title="全体進捗" note="数字の下の％は、1つ前の段階からの通過率">
        {!progress ? <Skeleton height={164} /> : progress.suppressed ? <Hidden height={164} n={progress.minCellSize} /> : <FunnelStrip data={progress} />}
      </Section>
      <Section title="エントリー推移">
        <TrendBlock data={trend} />
      </Section>
      <Section title="セグメント分析" note="内定承諾率 ＝ 内定承諾 ÷ 最終-合格">
        <SegmentBlock data={seg} />
      </Section>
      <Section title="詳細分析" note="エントリー月ごとに、その月にエントリーした学生がどこまで進んだかを数えています">
        {!detail ? (
          <Skeleton height={520} />
        ) : detail.suppressed ? (
          <Hidden height={200} n={detail.minCellSize} />
        ) : (
          <div className="stack">
            <div className="card flush">
              <div className="card-title">段階ごとの人数</div>
              <CountTable head="エントリー月" stages={detail.stages} rows={detail.rows} total={detail.total} kind="counts" name={ym} />
            </div>
            <div className="card flush">
              <div className="card-title">1つ前の段階からの通過率</div>
              <CountTable head="エントリー月" stages={detail.stages} rows={detail.rows} total={detail.total} kind="rates" name={ym} />
            </div>
          </div>
        )}
      </Section>
    </>
  );
}

function Delta({ now, before }: { now: number; before: number }) {
  const d = now - before;
  return (
    <span className={d >= 0 ? 'up' : 'down'}>
      {d >= 0 ? '▲' : '▼'} {num(Math.abs(d))}人
    </span>
  );
}

function TrendBlock({ data }: { data?: EntryTrend }) {
  const line = useMemo<EChartsOption | null>(() => {
    if (!data || data.suppressed) return null;
    return {
      animationDuration: 800,
      animationEasing: 'cubicOut',
      grid: { left: 40, right: 20, top: 28, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => `${v}人` },
      xAxis: {
        type: 'category',
        data: data.series.map((s) => ym(s.month)),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#C9D0DB' } },
        axisLabel: { color: '#5B6474', fontSize: 11 },
      },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#EDF0F4' } }, axisLabel: { color: '#5B6474', fontSize: 11 } },
      series: [
        {
          type: 'line',
          name: 'エントリー数',
          data: data.series.map((s) => s.entries),
          smooth: 0.2,
          symbolSize: 7,
          lineStyle: { width: 2.5, color: NAVY },
          itemStyle: { color: NAVY },
          areaStyle: {
            color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(11,47,110,0.18)' }, { offset: 1, color: 'rgba(11,47,110,0)' }] },
          },
          label: { show: true, position: 'top', color: NAVY, fontWeight: 600, fontSize: 11 },
        },
      ],
    };
  }, [data]);
  const pie = useMemo<EChartsOption | null>(() => {
    if (!data || data.suppressed) return null;
    const total = data.breakdown.reduce((n, b) => n + (b.count ?? 0), 0);
    return {
      animationDuration: 800,
      tooltip: { trigger: 'item', valueFormatter: (v) => `${v}人` },
      color: PIE,
      legend: { orient: 'horizontal', bottom: 0, left: 'center', icon: 'circle', itemWidth: 9, textStyle: { color: '#1B2433', fontSize: 12 } },
      series: [
        {
          type: 'pie',
          radius: ['42%', '68%'],
          center: ['50%', '44%'],
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
          label: { show: true, formatter: (p: any) => (p.percent >= 6 ? `${p.percent.toFixed(1)}%` : ''), color: '#fff', position: 'inside', fontWeight: 700, fontSize: 11 },
          data: data.breakdown.filter((b) => b.count !== null).map((b) => ({ name: b.name, value: b.count! })),
        },
      ],
      graphic: [{ type: 'text', left: 'center', top: '41%', style: { text: `${total}人`, fill: '#1B2433', fontSize: 15, fontWeight: 700, align: 'center' } } as any],
    };
  }, [data]);

  if (!data) return <Skeleton height={352} />;
  if (data.suppressed) return <Hidden height={352} n={data.minCellSize} />;
  return (
    <div className="trend">
      <div className="card trend-main">
        <div className="trend-kpis">
          <div className="mini">
            <div className="mini-label">今月（{ym(data.thisMonth.month)}）のエントリー数</div>
            <div className="mini-num">
              <CountUp value={data.thisMonth.entries} />
              <span className="unit">人</span>
            </div>
            <div className="mini-sub">
              前月から <Delta now={data.thisMonth.entries} before={data.thisMonth.prev} />
            </div>
          </div>
          <div className="mini">
            <div className="mini-label">直近30日（{md(data.asOf)}まで）のエントリー数</div>
            <div className="mini-num">
              <CountUp value={data.last30.entries} />
              <span className="unit">人</span>
            </div>
            <div className="mini-sub">
              その前の30日から <Delta now={data.last30.entries} before={data.last30.prior} />
            </div>
          </div>
        </div>
        {line && <Chart option={line} height={240} label="月ごとのエントリー数" />}
      </div>
      <div className="card">
        <div className="card-title">エントリー内訳（初回エントリー分類）</div>
        {pie && <Chart option={pie} height={300} label="初回エントリー分類ごとのエントリー数" />}
      </div>
    </div>
  );
}

function SegmentBlock({ data }: { data?: Segments }) {
  if (!data) return <Skeleton height={300} />;
  if (data.suppressed) return <Hidden height={300} n={data.minCellSize} />;
  const table = (title: string, rows: SegRow[], nameOf: (s: string) => string) => {
    const max = (k: string) => Math.max(0, ...rows.map((r) => (r.suppressed ? 0 : r.counts[k])));
    const maxRate = Math.max(0, ...rows.map((r) => (r.suppressed ? 0 : (r.acceptRate ?? 0))));
    return (
      <div className="card flush">
        <div className="tbl-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th>{title}</th>
                {data.columns.map((c) => (
                  <th key={c.key} className="num">
                    {c.label}
                  </th>
                ))}
                <th className="num">Δ内定承諾率</th>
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
                          {num(r.counts[c.key])}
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

/* ---------- 面接官別分析 ---------- */
export function InterviewerPage({ q, onError }: PageProps) {
  const progress = useMetric<Progress>('progress', q, onError);
  const data = useMetric<Interviewers>('interviewers', q, onError);
  const rows = data ? data.rows : [];
  return (
    <>
      <Section title="進捗" note="1次面接に参加した学生の、その後の進み方">
        {!progress ? <Skeleton height={164} /> : progress.suppressed ? <Hidden height={164} n={progress.minCellSize} /> : <FunnelStrip data={progress} from="first1Attended" />}
      </Section>
      <Section title="面接官別分析" note={data && data.unassigned > 0 ? `面接官が記録されていない学生が${data.unassigned}人います` : '1次面接官 ＝ 1次面接の合否を付けた評価者'}>
        {!data ? (
          <Skeleton height={520} />
        ) : rows.length === 0 ? (
          <div className="empty-note">まだ1次面接の結果が出た学生がいません。1次面接の合否が付くと、ここに面接官ごとの数字が出ます。</div>
        ) : (
          <div className="stack">
            <div className="card flush">
              <div className="card-title">1次面接合格からの到達率</div>
              <div className="tbl-wrap">
                <table className="dt">
                  <thead>
                    <tr>
                      <th>1次面接官</th>
                      <th className="num">Δ1次面接合格→2次面接合格</th>
                      <th className="num">Δ1次面接合格→最終面接合格</th>
                      <th className="num">Δ1次面接合格→内定承諾率</th>
                      <th className="num">Δ1次面接合格→入社率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows, data.total].map((r) => (
                      <tr key={r.name} className={r === data.total ? 'total' : ''}>
                        <th scope="row">{r.name}</th>
                        {r.suppressed ? (
                          <td colSpan={4} className="muted small">
                            少人数のため非表示
                          </td>
                        ) : (
                          (['second2Passed', 'finalPassed', 'accepted', 'joining'] as const).map((k) => (
                            <td key={k} className="num">
                              {pct(r.fromPass[k])}
                            </td>
                          ))
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card flush">
              <div className="card-title">段階ごとの人数</div>
              <CountTable head="1次面接官" stages={data.stages} rows={rows} total={data.total} kind="counts" />
            </div>
            <div className="card flush">
              <div className="card-title">1つ前の段階からの通過率</div>
              <CountTable head="1次面接官" stages={data.stages} rows={rows} total={data.total} kind="rates" />
            </div>
          </div>
        )}
      </Section>
    </>
  );
}

/* ---------- 職種別分析 ---------- */
export function JobTypePage({ q, onError }: PageProps) {
  const data = useMetric<JobTypes>('jobTypes', q, onError);
  if (!data)
    return (
      <>
        {[0, 1, 2, 3].map((i) => (
          <Section key={i} title={i === 0 ? '全体進捗' : '　'}>
            <Skeleton height={164} />
          </Section>
        ))}
      </>
    );
  if (data.suppressed) return <Hidden height={200} n={data.minCellSize} />;
  return (
    <>
      {data.noJobType > 0 && (
        <p className="page-note">希望職種は1次面接で記録されます。まだ記録されていない学生（{num(data.noJobType)}人）は「全体進捗」にだけ入ります。目標数は入力用スプレッドシートの「職種別目標」タブで変えられます。</p>
      )}
      <GroupStrips groups={[data.overall, ...data.groups]} withTarget />
    </>
  );
}

/* ---------- 学生別分析 ---------- */
export function StudentPage({ q, onError }: PageProps) {
  const data = useMetric<StudentBands>('studentBands', q, onError);
  if (!data)
    return (
      <>
        {[0, 1, 2, 3, 4].map((i) => (
          <Section key={i} title={i === 0 ? '全体進捗' : '　'}>
            <Skeleton height={164} />
          </Section>
        ))}
      </>
    );
  if (data.suppressed) return <Hidden height={200} n={data.minCellSize} />;
  const tones = ['red', 'navy', 'navy', 'teal', 'teal'] as const;
  return (
    <>
      {data.noDeviation > 0 && <p className="page-note">偏差値が分からない学生（{num(data.noDeviation)}人）は「全体進捗」にだけ入ります。</p>}
      <GroupStrips groups={[data.overall, ...data.groups]} tone={(i) => tones[i] ?? 'navy'} />
    </>
  );
}
