/**
 * 採用分析ページの上段（デザインの刷新分）：
 *  - 上段カード：主要な段階の人数、目標に対する達成リング、30日前からの増減
 *  - 累計グラフ：月末時点の累計と目標ライン（超えたら緑に変わる）
 *  - 予算の消化率（液体ゲージ）と、媒体ごとの単価（目標単価を超えたら脈打つ）
 * 数字はすべて /api/metrics から受け取る（画面に数字を埋め込まない）。
 * 目標は「KPI比較」、予算は「予算管理」を使う会社だけ取りにいく。
 */
import type { EChartsOption } from 'echarts';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import Chart from '../Chart';
import CountUp from '../CountUp';
import { num, Skeleton, ym } from './parts';
import type { SelBudget, SelCards, SelTarget } from './types';
import './overview.css';

const NAVY = '#0B2F6E';
const GOOD = '#15803D';

export function useOverview<T>(metric: string, q: string, enabled: boolean, onError: (m: string) => void): T | undefined {
  const [data, setData] = useState<T>();
  useEffect(() => {
    if (!enabled) return setData(undefined);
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
  }, [metric, q, enabled]);
  return data;
}

/** 画面に入ってから少し遅れて true になる（リングやゲージが0から伸びる演出のため） */
function useArrived(dep: unknown) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(false);
    const t = setTimeout(() => setOn(true), 60);
    return () => clearTimeout(t);
  }, [dep]);
  return on;
}

function Ring({ rate }: { rate: number }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const on = useArrived(rate);
  const shown = Math.min(1, rate / 100);
  const over = rate >= 100;
  return (
    <svg className={`ov-ring${over ? ' over' : ''}`} width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
      <defs>
        <linearGradient id="ov-ring-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1A4A9C" />
          <stop offset="1" stopColor="#0FA39A" />
        </linearGradient>
      </defs>
      <circle cx="46" cy="46" r={r} fill="none" stroke="#EEF1F5" strokeWidth="10" />
      <circle
        className="ov-ring-arc"
        cx="46"
        cy="46"
        r={r}
        fill="none"
        stroke={over ? GOOD : 'url(#ov-ring-g)'}
        strokeWidth="10"
        strokeLinecap="round"
        transform="rotate(-90 46 46)"
        strokeDasharray={c}
        strokeDashoffset={on ? c * (1 - shown) : c}
      />
    </svg>
  );
}

export function KpiCards({ cards, target }: { cards?: SelCards; target?: SelTarget }) {
  if (!cards) return <Skeleton height={150} />;
  if (cards.suppressed) return null;
  const goals = target && !target.suppressed && target.available ? target.targets : {};
  return (
    <div className="ov-cards">
      {cards.cards.map((c) => {
        const goal = goals[c.key];
        const rate = goal ? Math.round((c.count / goal) * 1000) / 10 : null;
        const d = c.count - c.prev;
        return (
          <div key={c.key} className="ov-card">
            <div className="ov-card-label">{c.label}</div>
            <div className="ov-card-body">
              {rate !== null && (
                <div className="ov-ring-box">
                  <Ring rate={rate} />
                  <span className="ov-ring-num">{Math.round(rate)}%</span>
                </div>
              )}
              <div>
                <div className="ov-card-num">
                  <CountUp value={c.count} />
                  <span className="unit">人</span>
                </div>
                {goal !== undefined && <div className="ov-card-goal">目標 {num(goal)}人</div>}
                <div className="ov-delta-row">
                  <span className={`ov-delta ${d >= 0 ? 'up' : 'down'}`}>
                    {d >= 0 ? '▲' : '▼'} {num(Math.abs(d))}人
                  </span>
                  <span className="ov-delta-sub">30日前比</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CumulativeCard({ cards, target }: { cards?: SelCards; target?: SelTarget }) {
  const cum = cards && !cards.suppressed ? cards.cumulative : null;
  const goal = cum && target && !target.suppressed && target.available ? target.targets[cum.key] : undefined;
  const last = cum?.series.at(-1)?.count ?? 0;
  const reached = goal !== undefined && last >= goal;
  const option = useMemo<EChartsOption | null>(() => {
    if (!cum) return null;
    const data = cum.series.map((s) => s.count);
    const max = Math.max(...data, goal ?? 0);
    const cross = goal === undefined ? -1 : data.findIndex((v) => v >= goal);
    return {
      animationDuration: 1400,
      animationEasing: 'cubicOut',
      grid: { left: 44, right: 24, top: 36, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => `${v}人` },
      xAxis: { type: 'category', data: cum.series.map((s) => ym(s.month).replace(/^\d+年/, '')), axisTick: { show: false }, axisLine: { lineStyle: { color: '#C9D0DB' } }, axisLabel: { color: '#5B6474', fontSize: 11 } },
      yAxis: { type: 'value', max: Math.ceil((max * 1.12) / 10) * 10, minInterval: 1, splitLine: { lineStyle: { color: '#EDF0F4' } }, axisLabel: { color: '#8A93A3', fontSize: 11 } },
      series: [
        {
          type: 'line',
          name: cum.label,
          data,
          symbol: 'circle',
          symbolSize: 9,
          lineStyle: { width: 3.5, color: NAVY },
          itemStyle: { color: NAVY },
          areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(15,163,154,0.22)' }, { offset: 1, color: 'rgba(15,163,154,0)' }] } },
          markLine:
            goal === undefined
              ? undefined
              : {
                  symbol: 'none',
                  silent: true,
                  lineStyle: { color: GOOD, type: 'dashed', width: 2 },
                  label: { formatter: `目標 ${num(goal)}人`, position: 'insideStartTop', color: GOOD, fontWeight: 700 },
                  data: [{ yAxis: goal }],
                },
        },
        // 目標を超えたところから先を緑で重ねる
        ...(cross < 0
          ? []
          : [
              {
                type: 'line' as const,
                name: `${cum.label}（目標超え）`,
                data: data.map((v, i) => (i >= Math.max(0, cross - 1) ? v : null)),
                symbol: 'circle',
                symbolSize: 10,
                lineStyle: { width: 4.5, color: GOOD },
                itemStyle: { color: GOOD },
                tooltip: { show: false },
                z: 3,
              },
            ]),
      ],
    };
  }, [cum, goal]);
  if (!cards) return <Skeleton height={340} />;
  if (!cum || !option) return null;
  return (
    <div className="ov-panel">
      <div className="ov-panel-head">
        <h3>{cum.label}の累計{goal !== undefined ? 'と目標' : ''}</h3>
        {reached && <span className="ov-reached">目標ライン突破</span>}
      </div>
      <Chart option={option} height={300} label={`${cum.label}の月末時点の累計`} />
    </div>
  );
}

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

export function BudgetGauge({ budget }: { budget?: SelBudget }) {
  const on = useArrived(budget && !budget.suppressed && budget.available ? budget.usedRate : 0);
  if (!budget) return <Skeleton height={340} />;
  if (budget.suppressed || !budget.available) return null;
  const rate = budget.usedRate ?? 0;
  const level = on ? Math.min(100, rate) : 0;
  const pace = budget.planRate === null ? '' : rate > budget.planRate + 5 ? '計画より早いペース' : rate < budget.planRate - 5 ? '計画より遅いペース' : '計画どおりのペース';
  return (
    <div className="ov-panel">
      <div className="ov-panel-head">
        <h3>予算の消化率</h3>
      </div>
      <div className="ov-gauge" role="img" aria-label={`予算の消化率 ${rate}%`}>
        <div className="ov-gauge-liquid" style={{ height: `${level}%` }}>
          <div className="ov-surface" />
        </div>
        <div className="ov-gauge-text">
          <div className="ov-gauge-num">{Math.round(rate)}%</div>
          {pace && <div className="ov-gauge-sub">{pace}（計画 {budget.planRate}%）</div>}
        </div>
      </div>
      <div className="ov-gauge-foot">
        <span>使用 {yen(budget.usedYen)}</span>
        <span>予算 {yen(budget.totalYen)}</span>
      </div>
    </div>
  );
}

export function UnitTable({ budget }: { budget?: SelBudget }) {
  if (!budget || budget.suppressed || !budget.available) return null;
  return (
    <div className="ov-panel flush">
      <div className="ov-panel-head pad">
        <h3>
          媒体別の{budget.unitLabel}単価{budget.unitTargetYen !== null ? `（目標 ${yen(budget.unitTargetYen)}）` : ''}
        </h3>
      </div>
      <table className="ov-table">
        <thead>
          <tr>
            <th>媒体</th>
            <th className="num">費用</th>
            <th className="num">{budget.unitLabel}</th>
            <th className="num">単価</th>
          </tr>
        </thead>
        <tbody>
          {budget.media.map((m) => (
            <tr key={m.name}>
              <td>{m.name}</td>
              <td className="num">{yen(m.costYen)}</td>
              <td className="num">{m.reached === null ? '—' : `${num(m.reached)}人`}</td>
              <td className="num">
                <span className={m.over ? 'ov-over' : ''}>{m.unitYen === null ? '—' : yen(m.unitYen)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
