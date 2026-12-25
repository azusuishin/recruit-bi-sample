import type { EChartsOption } from 'echarts';
import { useMemo, useState } from 'react';
import Chart from '../Chart';
import { AXIS, Card, CORAL, days, GRID, HiddenNote, INK, MUTED, num, Skel, TEAL, useMetric } from './pages';
import type { Hidden, Leadtime, LtStats } from './types';

/**
 * リードタイム（段階と段階の間にかかった日数）。
 * 中途DNTのすりあわせ（12/24）：オペレーションの質を見る案件で、リードタイムの短縮が定例の議題になるため。
 * 日数は暦日の中央値（docs/kpi-rules.md）。両方の日付がそろっている人だけで数える。
 */
export function LeadtimePage({ q, onError }: { q: string; onError: (m: string) => void }) {
  const d = useMetric<Leadtime | Hidden>('midLeadtime', q, onError);
  const totalIdx = d && !d.suppressed ? Math.max(0, d.intervals.findIndex((i) => i.total)) : 0;
  const [iv, setIv] = useState<number | null>(null);
  const [group, setGroup] = useState('routeType');
  const sel = iv ?? totalIdx;

  const monthOption = useMemo<EChartsOption | null>(() => {
    if (!d || d.suppressed) return null;
    return {
      grid: { left: 44, right: 16, top: 30, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => (v === null || v === undefined ? '—' : `${v}日`) },
      legend: { top: 0, right: 0, itemWidth: 14, itemHeight: 8, textStyle: { color: MUTED, fontSize: 11 } },
      xAxis: { type: 'category', data: d.byMonth.map((m) => m.label), axisTick: { show: false }, axisLabel: { color: MUTED }, axisLine: { lineStyle: { color: AXIS } } },
      yAxis: { type: 'value', name: '日', nameTextStyle: { color: MUTED }, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: MUTED } },
      series: [
        {
          name: '中央値',
          type: 'line',
          data: d.byMonth.map((m) => m.values[sel]?.median ?? null),
          connectNulls: false,
          symbolSize: 7,
          lineStyle: { color: '#0B2F6E', width: 2.5 },
          itemStyle: { color: '#0B2F6E' },
          label: { show: true, color: INK, fontSize: 11, formatter: (p) => (p.value === null ? '' : `${p.value}`) },
        },
        {
          name: '平均',
          type: 'line',
          data: d.byMonth.map((m) => m.values[sel]?.avg ?? null),
          symbol: 'none',
          lineStyle: { color: '#7DB7E8', width: 1.5, type: 'dashed' },
          itemStyle: { color: '#7DB7E8' },
        },
      ],
    };
  }, [d, sel]);

  const distOption = useMemo<EChartsOption | null>(() => {
    if (!d || d.suppressed || !d.dist.length) return null;
    return {
      grid: { left: 40, right: 12, top: 16, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => `${v}人` },
      xAxis: { type: 'category', data: d.dist.map((x) => x.label), axisTick: { show: false }, axisLabel: { color: MUTED }, axisLine: { lineStyle: { color: AXIS } } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: MUTED } },
      series: [{ type: 'bar', data: d.dist.map((x) => x.count), barWidth: '55%', itemStyle: { color: TEAL, borderRadius: [3, 3, 0, 0] }, label: { show: true, position: 'top', color: INK, fontSize: 11 } }],
    };
  }, [d]);

  if (!d) return <Skel h={560} />;
  if (d.suppressed) return <HiddenNote d={d} />;

  const total = d.intervals[totalIdx];
  const steps = d.intervals.filter((i) => !i.total);
  const max = Math.max(1, ...d.intervals.flatMap((i) => [i.cur.median ?? 0, i.prev.median ?? 0]));
  // 前年度より一番延びた区間（人数が少ない区間は除く）
  const worst = steps.filter((i) => i.diff !== null && i.cur.n >= d.smallRate && i.prev.n >= d.smallRate).sort((a, b) => b.diff! - a.diff!)[0];
  const g = d.groups.find((x) => x.key === group) ?? d.groups[0];
  const colMax = d.intervals.map((_, i) => Math.max(1, ...g.rows.map((r) => (r.suppressed ? 0 : (r.values[i].median ?? 0)))));

  return (
    <>
      <section className="mid-hero">
        <p className="mid-finding">
          {worst && worst.diff! > 0 ? (
            <>
              {d.prevLabel}と比べて、<b>{worst.label}</b>が <b style={{ color: CORAL }}>{worst.diff!.toFixed(1)}日</b> 延びています（{days(worst.prev.median)} → {days(worst.cur.median)}）
            </>
          ) : worst ? (
            <>{d.prevLabel}と比べて、延びた区間はありません</>
          ) : (
            <>区間ごとの日数（中央値）</>
          )}
        </p>
        <div className="mid-kpis lt">
          <LtKpi label={total ? total.label : '全体'} s={total?.cur} diff={total?.diff ?? null} prevLabel={d.prevLabel} />
          <div className="mid-kpi">
            <span className="mid-lab">選考中で、14日を超えて動きが無い人</span>
            <span className="n mid-kpi-v" style={{ color: d.stuck.over14 ? CORAL : INK }}>
              {num(d.stuck.over14)}
              <small>人</small>
            </span>
            <span className="mid-note">いま選考中 {num(d.stuck.total)}人のうち（{d.asOf.replaceAll('-', '/')}時点）</span>
          </div>
        </div>
      </section>

      <Card title="区間ごとの日数" aside={<LtLegend fy={d.fyLabel} prev={d.prevLabel} />} flush>
        <div className="mid-scroll">
          <table className="mid-t lt-table">
            <thead>
              <tr>
                <th>区間</th>
                <th className="bar-col wide l">中央値</th>
                <th>中央値</th>
                <th>平均</th>
                <th>人数</th>
                <th>{d.prevLabel}</th>
                <th>差</th>
              </tr>
            </thead>
            <tbody>
              {d.intervals.map((i, idx) => {
                const small = i.cur.n < d.smallRate;
                return (
                  <tr key={i.label} className={i.total ? 'total' : ''}>
                    <th>
                      <button className={`mid-th-btn lt-pick${idx === sel ? ' on' : ''}`} onClick={() => setIv(idx)} title="下の推移と内訳をこの区間で見る">
                        {i.label}
                      </button>
                    </th>
                    <td className="bar-col wide">
                      <span className="lt-bar">
                        <i style={{ width: `${((i.cur.median ?? 0) / max) * 100}%` }} />
                        {i.prev.median !== null && <b style={{ left: `${(i.prev.median / max) * 100}%` }} />}
                      </span>
                    </td>
                    <td className="n" style={{ color: small ? '#8A93A3' : INK, fontWeight: 700 }}>
                      {days(i.cur.median)}
                    </td>
                    <td className="n muted">{days(i.cur.avg)}</td>
                    <td className="n muted">{num(i.cur.n)}</td>
                    <td className="n muted">{days(i.prev.median)}</td>
                    <td className="n">
                      <DayDiff v={i.diff} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`登録月ごとの推移：${d.intervals[sel]?.label ?? ''}`} aside={<IntervalSelect d={d} value={sel} onChange={setIv} />}>
        {monthOption && <Chart option={monthOption} height={260} label="登録月ごとのリードタイム" />}
      </Card>

      <Card
        title="分けて見る"
        aside={
          <div className="mid-seg small" role="group" aria-label="分け方">
            {d.groups.map((x) => (
              <button key={x.key} aria-pressed={x.key === g.key} onClick={() => setGroup(x.key)}>
                {x.label}
              </button>
            ))}
          </div>
        }
        flush
      >
        <div className="mid-scroll tall">
          <table className="mid-t lt-heat">
            <thead>
              <tr>
                <th>{g.label}</th>
                <th>人数</th>
                {d.intervals.map((i, idx) => (
                  <th key={i.label} className={idx === sel ? 'is-picked' : ''}>
                    {i.label.split('→').map((s, k) => (
                      <span key={k} className="lt-th">
                        {k > 0 && '→'}
                        {s}
                      </span>
                    ))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) =>
                r.suppressed ? (
                  <tr key={r.name} className="muted-row">
                    <th className="wrap">{r.name}</th>
                    <td className="n" colSpan={d.intervals.length + 1}>
                      人数が少ないため表示していません
                    </td>
                  </tr>
                ) : (
                  <tr key={r.name}>
                    <th className="wrap">{r.name}</th>
                    <td className="n">{num(r.count)}</td>
                    {r.values.map((v, i) => (
                      <HeatCell key={i} v={v} max={colMax[i]} small={d.smallRate} />
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <p className="mid-note pad">中央値（日）。色が濃いほど日数が長い（列ごと）。灰色の数字は{d.smallRate}人未満で、ぶれやすい値です</p>
      </Card>

      <Card title="いま選考中の人が、最後の動きから何日たっているか" flush>
        <div className="mid-scroll">
          <table className="mid-t">
            <thead>
              <tr>
                <th>いまの段階</th>
                <th>人数</th>
                {d.stuck.bands.map((b) => (
                  <th key={b}>{b}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.stuck.rows.map((r) =>
                r.suppressed ? (
                  <tr key={r.name} className="muted-row">
                    <th>{r.name}</th>
                    <td className="n" colSpan={d.stuck.bands.length + 1}>
                      人数が少ないため表示していません
                    </td>
                  </tr>
                ) : (
                  <tr key={r.name}>
                    <th>{r.name}</th>
                    <td className="n">{num(r.count)}</td>
                    {r.counts.map((c, i) => (
                      <td key={i} className="n" style={i >= 2 && c > 0 ? { color: CORAL, fontWeight: 700 } : undefined}>
                        {c ? num(c) : '—'}
                      </td>
                    ))}
                  </tr>
                ),
              )}
              {!d.stuck.rows.length && (
                <tr>
                  <td className="l" colSpan={d.stuck.bands.length + 2}>
                    いま選考中の人はいません
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mid-note pad">最後の動き＝登録・応募・選考の日時・結果連絡のうち一番新しい日。年度に関係なく、いま選考中の人を数えます（絞り込みは効きます）</p>
      </Card>

      {distOption && (
        <Card title={`${d.totalLabel}の分布`}>
          <Chart option={distOption} height={220} label={`${d.totalLabel}の分布`} />
        </Card>
      )}
    </>
  );
}

function LtKpi(p: { label: string; s?: LtStats; diff: number | null; prevLabel: string }) {
  return (
    <div className="mid-kpi">
      <span className="mid-lab">{p.label}（中央値）</span>
      <span className="n mid-kpi-v">
        {p.s?.median === null || p.s?.median === undefined ? '—' : p.s.median.toFixed(p.s.median % 1 ? 1 : 0)}
        <small>日</small>
      </span>
      <span className="mid-note">
        {p.prevLabel}比 <DayDiff v={p.diff} />・平均 {days(p.s?.avg ?? null)}・{num(p.s?.n ?? 0)}人
      </span>
    </div>
  );
}

/** 日数の差。短くなったら良い（緑）、延びたら注意（橙）。色だけでなく▲▼も付ける */
function DayDiff({ v }: { v: number | null }) {
  if (v === null) return <span className="muted">—</span>;
  if (v === 0) return <span className="muted">±0日</span>;
  return <span style={{ color: v < 0 ? '#15803D' : CORAL, fontWeight: 700 }}>{v < 0 ? `▼${Math.abs(v).toFixed(1)}日` : `▲${v.toFixed(1)}日`}</span>;
}

function HeatCell({ v, max, small }: { v: LtStats; max: number; small: number }) {
  if (v.median === null) return <td className="n muted">—</td>;
  const a = Math.min(1, v.median / max);
  const few = v.n < small;
  return (
    <td className="n" style={{ background: few ? undefined : `rgba(26,74,156,${(a * 0.32).toFixed(3)})`, color: few ? '#8A93A3' : INK }} title={`平均 ${days(v.avg)}・${v.n}人`}>
      {days(v.median)}
    </td>
  );
}

function IntervalSelect({ d, value, onChange }: { d: Leadtime; value: number; onChange: (i: number) => void }) {
  return (
    <label className="mid-sort">
      区間
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {d.intervals.map((i, idx) => (
          <option key={i.label} value={idx}>
            {i.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function LtLegend({ fy, prev }: { fy: string; prev: string }) {
  return (
    <div className="mid-legend">
      <i style={{ background: 'linear-gradient(90deg, #22c3b5, #1a4a9c)' }} />
      {fy}
      <i className="tick" style={{ background: '#0B2F6E' }} />
      {prev}
    </div>
  );
}
