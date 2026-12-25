import type { EChartsOption } from 'echarts';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import Chart from '../Chart';
import CountUp from '../CountUp';
import { BudgetEditor, type StageOption, TargetEditor } from './PlanEditor';
import type { Budget, BudgetLine, Education, EduRow, Channel, Hidden, Job, List, Monthly, MonthRow, Overview, Person, Tally, Target } from './types';

// 色は「採用BI デザインの決まり」に合わせる（青と青緑の2系統。差し色は意味があるときだけ：良い＝緑、注意＝橙）
const INK = '#111827';
/** 主要な系列（今年度・積み上げなど） */
const TEAL = '#1A4A9C';
/** 注意（前年より下がった・目標に届かない・予算超過） */
const CORAL = '#C2410C';
const MUTED = '#5B6474';
/** 比べる側（前年度）・薄い系列 */
const SAND = '#C9D1DC';
const GOOD = '#15803D';
const AXIS = '#CFD6DF';
const GRID = '#EEF1F5';
/**
 * 系列が多いとき（経路・媒体など）の色。新卒DNTのすりあわせで「同系色だと見分けにくい」とあったため、
 * 青と青緑の系統の中で、隣どうしの明るさと色みが大きく変わる順に並べる
 */
const PIE = ['#1A4A9C', '#0FA39A', '#7DB7E8', '#0B2F6E', '#8FD8CE', '#B8C0CC', '#3E7BD6', '#0B6E68', '#C7DEF5', '#5B6474', '#5FC7BD', '#DDE2E9'];

const num = (n: number) => n.toLocaleString('ja-JP');
const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : `${v.toFixed(d)}%`);
/** 率の内訳（マウスを乗せると出る）。割り方によって、表の人数どうしの割り算とは合わないことがあるため */
const frac = (a: number | undefined, b: number | undefined) => (b ? `${num(a ?? 0)}人 ÷ ${num(b)}人` : '割る人数が0人');
const pt = (v: number | null) => (v === null ? '' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}pt`);
const yen = (v: number | null) => (v === null ? '—' : `¥${num(v)}`);
const man = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(2)}億円` : `${num(Math.round(v))}万円`);
const days = (v: number | null) => (v === null ? '—' : `${v.toFixed(v % 1 ? 1 : 0)}日`);
const ymd = (d: string) => d.replaceAll('-', '/');

type Props = { q: string; onError: (m: string) => void };

/** 目標・予算を画面から入力するための情報 */
export interface EditProps {
  canEdit: boolean;
  clientId: string;
  fy: number;
  fyLabel: string;
  depts: string[];
  routes: string[];
  stages: StageOption[];
  onSaved: () => void;
}

/** 指標1つ分を取ってくる。条件が変わったら取り直す（前の数字は残したまま差し替える） */
function useMetric<T>(metric: string, q: string, onError: (m: string) => void): T | undefined {
  const [data, setData] = useState<T>();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api<T>(`/api/metrics/${metric}?${q}`)
        .then((d) => alive && setData(d))
        .catch((e) => alive && onError(e.message));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [metric, q]);
  return data;
}

function Card(p: { title?: string; note?: ReactNode; aside?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className={`mid-card${p.flush ? ' flush' : ''}`}>
      {(p.title || p.aside) && (
        <div className="mid-card-head">
          <div>
            {p.title && <h2>{p.title}</h2>}
            {p.note && <p className="mid-note">{p.note}</p>}
          </div>
          {p.aside}
        </div>
      )}
      {p.children}
    </section>
  );
}

const Skel = ({ h = 320 }: { h?: number }) => <div className="mid-skel" style={{ height: h }} aria-label="読み込み中" />;
const HiddenNote = ({ d }: { d: Hidden }) => <div className="mid-empty">対象が{d.minCellSize}人未満のため表示していません</div>;

function Seg<T extends string>(p: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="mid-seg small" role="group" aria-label={p.label}>
      {p.options.map(([k, l]) => (
        <button key={k} aria-pressed={p.value === k} onClick={() => p.onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Delta({ v, unit = 'pt', good = 'up' }: { v: number | null; unit?: 'pt' | '%' | '人'; good?: 'up' | 'down' }) {
  if (v === null || Number.isNaN(v)) return null;
  const ok = good === 'up' ? v >= 0 : v <= 0;
  const text = unit === 'pt' ? pt(v) : `${v >= 0 ? '+' : '−'}${num(Math.abs(Math.round(v)))}${unit}`;
  return <span style={{ color: ok ? GOOD : CORAL, fontWeight: 700 }}>{text}</span>;
}

/** 率の色：全体より高いと青緑、半分未満は橙、件数が少ないと灰色 */
function rateTone(rate: number | null, all: number | null, n: number, small: number) {
  if (rate === null) return { color: MUTED };
  if (n < small) return { color: '#8A93A3' };
  if (all !== null && rate >= all) return { color: '#0F766E', fontWeight: 700 };
  if (all !== null && rate < all / 2) return { color: CORAL, fontWeight: 700 };
  return { color: INK };
}

/* =================== 全体 =================== */
export function OverviewPage({ q, onError }: Props) {
  const d = useMetric<Overview | Hidden>('midOverview', q, onError);
  const [hiddenStages, setHiddenStages] = useHiddenStages();
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const worst = d.flow.find((s) => s.key === d.worst);
  const max = Math.max(...d.flow.map((s) => Math.max(s.count, s.prevCount)), 1);
  const prevWord = d.samePeriod ? `${d.prevLabel}の同時期` : d.prevLabel;
  const k = d.kpis;
  const chg = k.entry.prev ? Math.round((k.entry.value / k.entry.prev - 1) * 100) : null;
  const bar = (title: string, s: { cur: (number | null)[]; prev: number[] }): EChartsOption => ({
    grid: { left: 44, right: 8, top: 30, bottom: 24 },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: MUTED, fontSize: 11 } },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: d.trends.months, axisTick: { show: false }, axisLine: { lineStyle: { color: AXIS } }, axisLabel: { color: MUTED } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: MUTED } },
    series: [
      { name: d.prevLabel, type: 'bar', data: s.prev, itemStyle: { color: SAND, borderRadius: [2, 2, 0, 0] }, barGap: '8%' },
      { name: d.fyLabel, type: 'bar', data: s.cur, itemStyle: { color: TEAL, borderRadius: [2, 2, 0, 0] } },
    ],
    aria: { enabled: true, label: { description: title } },
  });
  return (
    <>
      <div className="mid-hero">
        <p className="mid-finding">
          {worst ? (
            <>
              {prevWord}と比べて、<b>{worst.label}</b>の通過率が <b style={{ color: CORAL }}>{Math.abs(worst.diff!).toFixed(1)}pt</b> 下がっています（{pct(worst.prevRate)} → {pct(worst.rate)}）
            </>
          ) : (
            <>{prevWord}と比べて、通過率が下がった段階はありません</>
          )}
        </p>
        <div className="mid-kpis">
          <Kpi label="エントリー" value={num(k.entry.value)} unit="人" sub={<>{prevWord}より {chg === null ? '—' : <Delta v={chg} unit="%" />}</>} />
          <Kpi label="エントリー→内定" value={pct(k.offerRate.value, 2)} sub={<>{prevWord}より <Delta v={k.offerRate.value !== null && k.offerRate.prev !== null ? k.offerRate.value - k.offerRate.prev : null} /></>} />
          <Kpi label="最終面接の通過率" value={pct(k.finalRate.value)} sub={<>{prevWord}より <Delta v={k.finalRate.value !== null && k.finalRate.prev !== null ? k.finalRate.value - k.finalRate.prev : null} /></>} />
          <Kpi label="内定承諾" value={num(k.accepted.value)} unit="人" sub={<>{prevWord}より <Delta v={k.accepted.value - k.accepted.prev} unit="人" /></>} />
          <Kpi label="対象の求人" value={num(k.jobs)} unit="件" sub="エントリーがあった求人の数" />
        </div>
      </div>

      <Card
        title={`選考の流れ — ${d.fyLabel}と${prevWord}`}
        aside={
          <div className="mid-ctrls">
            <div className="mid-legend">
              <i style={{ background: TEAL }} />
              {d.fyLabel}
              <i className="tick" />
              {prevWord}
            </div>
            <StagePicker stages={d.flow} hidden={hiddenStages} onChange={setHiddenStages} />
          </div>
        }
      >
        <div className="mid-flow" role="table" aria-label="選考の流れ">
          <div className="mid-flow-row head" role="row">
            <span role="columnheader">段階</span>
            <span role="columnheader" />
            <span role="columnheader">人数</span>
            <span role="columnheader">通過率</span>
            <span role="columnheader">前年度の率</span>
            <span role="columnheader">差</span>
          </div>
          {d.flow.filter((s) => !hiddenStages.includes(s.key)).map((s) => (
            <div className="mid-flow-row" role="row" key={s.key}>
              <span role="cell" className="mid-flow-label">
                {s.label}
                {s.sub && <small>{s.sub}</small>}
              </span>
              <span role="cell" className="mid-flow-bar">
                <i style={{ width: `${Math.max(0.4, (s.count / max) * 100)}%` }} />
                <b style={{ left: `${Math.max(0.3, (s.prevCount / max) * 100)}%` }} title={`${prevWord} ${num(s.prevCount)}人`} />
              </span>
              <span role="cell" className="n strong">
                <CountUp value={s.count} />
              </span>
              <span role="cell" className="n" title={s.from && frac(s.num, s.den)}>
                {pct(s.rate)}
                {s.from && <small className="mid-frac">{num(s.num)}÷{num(s.den)}</small>}
              </span>
              <span role="cell" className="n muted" title={s.from && frac(s.prevNum, s.prevDen)}>{pct(s.prevRate)}</span>
              <span role="cell" className="n">
                {s.key === d.worst ? <em className="mid-worst">{pt(s.diff)}</em> : <Delta v={s.diff} />}
              </span>
            </div>
          ))}
        </div>
        <p className="mid-note pad">
          通過率は1つ前の段階からの割合で、小さい数字は割り算の中身（人数）です。待っている人を外すため、左の人数どうしの割り算とは合わないことがあります。最終面接は、2次面接を行わない求人もあるため1次通過からの割合（最終面接の予約率）です。内定には、最終面接を受けずに内定した{d.noFinal}人を含みます。
        </p>
      </Card>

      <div className="mid-grid3">
        <Card title="月ごとのエントリー">
          <Chart option={bar('月ごとのエントリー', d.trends.entries)} height={230} label="月ごとのエントリー" />
        </Card>
        <Card title="月ごとの内定">
          <Chart option={bar('月ごとの内定', d.trends.offers)} height={230} label="月ごとの内定" />
        </Card>
        <Card title="直近のエントリー" note="年度に関係なく、データ基準日から数えます">
          <div className="mid-recent">
            {d.recent.map((r) => (
              <div key={r.label}>
                <span className="mid-lab">{r.label}</span>
                <span className="n big">{num(r.value)}</span>
                <span className="mid-note">{r.delta === null ? ' ' : <>{r.deltaLabel} <Delta v={r.delta} unit="人" /></>}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

/**
 * 表示する段階を選ぶ（新卒DNTの「表示したい指標を選べる」にそろえる）。表示だけを変え、数え方・通過率は変えない。
 * 選んだ内容は、このブラウザにだけ覚えておく（読めない環境では毎回すべて表示）
 */
const STAGE_KEY = 'mid-hidden-stages';
function useHiddenStages(): [string[], (v: string[]) => void] {
  const [v, setV] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const set = (next: string[]) => {
    setV(next);
    try {
      localStorage.setItem(STAGE_KEY, JSON.stringify(next));
    } catch {
      /* 覚えられなくても表示は変える */
    }
  };
  return [v, set];
}

function StagePicker(p: { stages: { key: string; label: string }[]; hidden: string[]; onChange: (v: string[]) => void }) {
  const shown = p.stages.length - p.stages.filter((s) => p.hidden.includes(s.key)).length;
  return (
    <details className="mid-pick">
      <summary>
        表示する段階（{shown}/{p.stages.length}）
      </summary>
      <div className="mid-pick-body">
        {p.stages.map((s) => (
          <label key={s.key}>
            <input
              type="checkbox"
              checked={!p.hidden.includes(s.key)}
              onChange={(e) => p.onChange(e.target.checked ? p.hidden.filter((k) => k !== s.key) : [...p.hidden, s.key])}
            />
            {s.label}
          </label>
        ))}
        <button className="flow-link" onClick={() => p.onChange([])} disabled={!p.hidden.length}>
          すべて表示
        </button>
        <span className="mid-note">表示だけを変えます。通過率は計算式の段階からのままです</span>
      </div>
    </details>
  );
}

function Kpi(p: { label: string; value: string; unit?: string; sub: ReactNode }) {
  return (
    <div className="mid-kpi">
      <span className="mid-lab">{p.label}</span>
      <span className="n mid-kpi-v">
        {p.value}
        {p.unit && <small>{p.unit}</small>}
      </span>
      <span className="mid-note">{p.sub}</span>
    </div>
  );
}

/* =================== 経路・紹介会社 =================== */
const TYPE_ORDER = ['紹介会社', '直接応募', '掲載媒体', 'DR', '社員紹介', 'その他', '不明'];
export function ChannelPage({ q, onError }: Props) {
  const d = useMetric<Channel | Hidden>('midChannel', q, onError);
  const [sort, setSort] = useState<'group' | 'entry' | 'rate' | 'offer'>('group');
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const all = d.total.rate;
  const tE = d.total.entry || 1;
  const tO = d.total.offer || 1;
  const routes = [...d.byRoute].sort((a, b) => {
    const v = (x: typeof a, k: 'entry' | 'rate' | 'offer') => (x.suppressed ? -1 : (x[k] ?? -1));
    if (sort === 'group') return TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || v(b, 'entry') - v(a, 'entry');
    return v(b, sort) - v(a, sort);
  });
  const rateCell = (x: { suppressed: false; rate: number | null; num: number; den: number }) => (
    <td className="n" title={frac(x.num, x.den)} style={rateTone(x.rate, all, x.den, d.smallRate * 10)}>
      {pct(x.rate, 2)}
    </td>
  );
  return (
    <>
      <Card title="経路の種類ごと" note={`棒は全体に占める割合（エントリーと内定）。エントリー→内定は全体（${pct(all, 2)}）より高いと青緑、半分未満は橙`} flush>
        <div className="mid-scroll">
          <table className="mid-t">
            <thead>
              <tr>
                <th>経路の種類</th>
                <th>エントリー</th>
                <th className="bar-col" />
                <th>エントリー→内定</th>
                <th>内定</th>
                <th className="bar-col" />
                <th>内定承諾率</th>
                <th>内定承諾</th>
              </tr>
            </thead>
            <tbody>
              {d.byType.map((r) =>
                r.suppressed ? (
                  <tr key={r.label}>
                    <th>{r.label}</th>
                    <td colSpan={7} className="muted">少人数のため伏せています</td>
                  </tr>
                ) : (
                  <tr key={r.label}>
                    <th>{r.label}</th>
                    <td className="n">{num(r.entry)}</td>
                    <td className="bar-col">
                      <span className="mini-bar sand" style={{ width: `${Math.max(2, (r.entry / tE) * 100)}%` }} />
                      <small>{pct((r.entry / tE) * 100, 0)}</small>
                    </td>
                    {rateCell(r)}
                    <td className="n">{num(r.offer)}</td>
                    <td className="bar-col">
                      <span className="mini-bar" style={{ width: `${Math.max(2, (r.offer / tO) * 100)}%` }} />
                      <small>{pct((r.offer / tO) * 100, 0)}</small>
                    </td>
                    <td className="n" title={frac(r.acceptNum, r.acceptDen)}>{pct(r.acceptRate, 0)}</td>
                    <td className="n strong">{num(r.accept)}</td>
                  </tr>
                ),
              )}
              <tr className="total">
                <th>全体</th>
                <td className="n">{num(d.total.entry)}</td>
                <td />
                <td className="n">{pct(d.total.rate, 2)}</td>
                <td className="n">{num(d.total.offer)}</td>
                <td />
                <td className="n">{pct(d.total.acceptRate, 0)}</td>
                <td className="n strong">{num(d.total.accept)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="経路と紹介会社の担当者ごと"
        flush
        aside={
          <label className="mid-sort">
            並び順
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="group">経路の種類順</option>
              <option value="entry">エントリーの多い順</option>
              <option value="rate">エントリー→内定の高い順</option>
              <option value="offer">内定の多い順</option>
            </select>
          </label>
        }
      >
        <div className="mid-scroll tall">
          <table className="mid-t">
            <thead>
              <tr>
                <th>経路の種類</th>
                <th className="l">経路</th>
                <th className="l">紹介会社の担当者</th>
                <th>エントリー</th>
                <th>エントリー→内定</th>
                <th>内定</th>
                <th>内定承諾率</th>
                <th>内定承諾</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={`${r.type}/${r.route}/${r.agent}`}>
                  <th className="muted">{r.type}</th>
                  <td className="l strong">{r.route}</td>
                  <td className="l">{r.agent}</td>
                  {r.suppressed ? (
                    <td colSpan={5} className="muted">少人数のため伏せています</td>
                  ) : (
                    <>
                      <td className="n">{num(r.entry)}</td>
                      {rateCell(r)}
                      <td className="n">{num(r.offer)}</td>
                      <td className="n" title={frac(r.acceptNum, r.acceptDen)}>{pct(r.acceptRate, 0)}</td>
                      <td className="n strong">{num(r.accept)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* =================== 求人・事業部 =================== */
export function JobPage({ q, onError }: Props) {
  const d = useMetric<Job | Hidden>('midJob', q, onError);
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const shareAll = d.columns.map((_, i) => (d.total[0] ? d.total[i] / d.total[0] : 0));
  const maxEntry = Math.max(...d.byCat.map((c) => (c.suppressed ? 0 : c.entry)), 1);
  let lastDept = '';
  return (
    <>
      <Card title="求人カテゴリごと" note={`エントリーの多い順。エントリー→内定は全体（${pct(d.totalRate, 2)}）より高いと青緑、半分未満は橙`} flush>
        <div className="mid-scroll">
          <table className="mid-t">
            <thead>
              <tr>
                <th>求人カテゴリ</th>
                <th>エントリー</th>
                <th className="bar-col" />
                <th>エントリー→内定</th>
                <th>内定</th>
              </tr>
            </thead>
            <tbody>
              {d.byCat.map((c) =>
                c.suppressed ? (
                  <tr key={c.label}>
                    <th>{c.label}</th>
                    <td colSpan={4} className="muted">少人数のため伏せています</td>
                  </tr>
                ) : (
                  <tr key={c.label}>
                    <th>{c.label}</th>
                    <td className="n">{num(c.entry)}</td>
                    <td className="bar-col">
                      <span className="mini-bar sand" style={{ width: `${(c.entry / maxEntry) * 100}%` }} />
                    </td>
                    <td className="n" title={frac(c.num, c.den)} style={rateTone(c.rate, d.totalRate, c.den, 50)}>
                      {pct(c.rate, 2)}
                    </td>
                    <td className="n strong">{num(c.offer)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="事業部 × 求人カテゴリの選考の流れ" note="色の濃さは、エントリーに対する割合が全体より高いか（濃いほど先へ進んでいる）" flush>
        <div className="mid-scroll">
          <table className="mid-t heat">
            <thead>
              <tr>
                <th>事業部</th>
                <th className="l">求人カテゴリ</th>
                {d.columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.matrix.map((r) => {
                const first = r.dept !== lastDept;
                lastDept = r.dept;
                return (
                  <tr key={`${r.dept}/${r.cat}`} className={first ? 'group-start' : ''}>
                    <th>{first ? r.dept : ''}</th>
                    <td className="l">{r.cat}</td>
                    {r.suppressed ? (
                      <td colSpan={d.columns.length} className="muted">少人数のため伏せています</td>
                    ) : (
                      r.counts.map((v, i) => {
                        const share = r.counts[0] ? v / r.counts[0] : 0;
                        const ratio = i === 0 || !shareAll[i] ? 0 : Math.min(2, share / shareAll[i]);
                        const a = i === 0 ? 0 : Math.max(0, (ratio - 0.6) / 1.4);
                        return (
                          <td key={i} className="n" style={{ background: `rgba(15,163,154,${(a * 0.4).toFixed(3)})`, color: INK }}>
                            {num(v)}
                          </td>
                        );
                      })
                    )}
                  </tr>
                );
              })}
              <tr className="total">
                <th>全体</th>
                <td />
                {d.total.map((v, i) => (
                  <td key={i} className="n">
                    {num(v)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* =================== 月ごと・離脱・日数 =================== */
export function MonthlyPage({ q, onError }: Props) {
  const d = useMetric<Monthly | Hidden>('midMonthly', q, onError);
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const rows = d.rows.filter((r): r is MonthRow => !r.suppressed);
  const dropColors = ['#B8C0CC', '#7DB7E8', '#1A4A9C'];
  const option: EChartsOption = {
    grid: { left: 40, right: 8, top: 34, bottom: 24 },
    legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: MUTED, fontSize: 11 } },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: d.rows.map((r) => r.label), axisTick: { show: false }, axisLabel: { color: MUTED }, axisLine: { lineStyle: { color: AXIS } } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: MUTED } },
    series: d.drops.map((name, i) => ({
      name,
      type: 'bar',
      stack: 'drop',
      data: d.rows.map((r) => (r.suppressed ? 0 : r.drops[i])),
      itemStyle: { color: dropColors[i % dropColors.length] },
      barWidth: '55%',
    })),
  };
  const t = d.total.suppressed ? null : d.total;
  return (
    <>
      <Card title="離脱の内訳（登録月ごと）" note="見送り・選考辞退・内定辞退の人数。段階の間の日数は「リードタイム」のページにあります">
        <Chart option={option} height={260} label="登録月ごとの離脱の内訳" />
      </Card>

      <Card title="登録月ごとの人数と通過率" note="人数の下は通過率（1つ前の段階から。最終面接は1次通過から）" flush>
        <div className="mid-scroll">
          <table className="mid-t month">
            <thead>
              <tr>
                <th>登録月</th>
                {d.columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
                <th>見送り・辞退</th>
                <th>{d.totalLabel || '応募→承諾'}（平均）</th>
              </tr>
            </thead>
            <tbody>
              {[...rows, ...(t ? [{ ...t, label: '合計' }] : [])].map((r) => (
                <tr key={r.label} className={r.label === '合計' ? 'total' : ''}>
                  <th>{r.label}</th>
                  {r.counts.map((c, i) => (
                    <td key={i} className="n">
                      {num(c)}
                      {i > 0 && <small title={frac(r.nums[i], r.bases[i])} style={r.bases[i] < 5 ? { color: '#8A93A3' } : undefined}>{pct(r.rates[i])}</small>}
                    </td>
                  ))}
                  <td className="n">{num(r.drops.reduce((a, b) => a + b, 0))}</td>
                  <td className="n">{days(r.days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* =================== 担当者別 =================== */
export function PersonPage({ q, onError }: Props) {
  const d = useMetric<Person | Hidden>('midPerson', q, onError);
  const [sort, setSort] = useState<'n' | 'rate' | 'offerRate' | 'final'>('n');
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const val = (r: Person['rows'][number]) => {
    if (r.suppressed) return -1;
    if (sort === 'n') return r.first.n;
    if (sort === 'rate') return r.first.den >= d.smallRate ? (r.first.rate ?? -1) : -1;
    if (sort === 'offerRate') return r.offerDen >= d.smallRate ? (r.offerRate ?? -1) : -1;
    return r.final.n;
  };
  const rows = [...d.rows].sort((a, b) => val(b) - val(a));
  const rate = (v: number | null, a: number, n: number) => <td className="n" title={frac(a, n)} style={{ color: n < d.smallRate ? '#8A93A3' : INK, fontWeight: n < d.smallRate ? 400 : 700 }}>{n ? pct(v) : '—'}</td>;
  const t = (x: Tally) => [x.n, x.wait, x.pass, x.fail, x.decline];
  return (
    <>
      <div className="mid-defs">
        <span><b>設定数</b>：面接が予約された数</span>
        <span><b>通過率</b>：通過 ÷ 設定数（割る人は上の「率の割り方」で変わります）</span>
        <span><b>内定</b>：その面接官の1次面接を受け、内定した人数</span>
        <span><b>内定者出現率</b>：内定 ÷ 1次面接の設定数（同上）</span>
      </div>
      <Card
        title="面接官ごとの1次面接・最終面接"
        flush
        aside={
          <label className="mid-sort">
            並び順
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="n">1次の設定数の多い順</option>
              <option value="rate">1次の通過率の高い順</option>
              <option value="offerRate">内定者出現率の高い順</option>
              <option value="final">最終の設定数の多い順</option>
            </select>
          </label>
        }
      >
        <div className="mid-scroll tall">
          <table className="mid-t">
            <thead>
              <tr>
                <th rowSpan={2}>面接官</th>
                <th colSpan={6} className="grp">1次面接</th>
                <th colSpan={2} className="grp">内定</th>
                <th colSpan={4} className="grp">最終面接</th>
              </tr>
              <tr>
                <th>設定数</th>
                <th>選考中</th>
                <th>通過</th>
                <th>不通過</th>
                <th>辞退</th>
                <th>通過率</th>
                <th>内定</th>
                <th>出現率</th>
                <th>設定数</th>
                <th>通過</th>
                <th>辞退</th>
                <th>通過率</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                r.suppressed ? (
                  <tr key={r.name}>
                    <th>{r.name}</th>
                    <td colSpan={12} className="muted">少人数のため伏せています</td>
                  </tr>
                ) : (
                  <tr key={r.name}>
                    <th>{r.name}</th>
                    {t(r.first).map((v, i) => (
                      <td key={i} className={`n${i === 0 ? ' strong' : ''}`}>
                        {r.first.n ? num(v) : '—'}
                      </td>
                    ))}
                    {rate(r.first.rate, r.first.num, r.first.den)}
                    <td className="n">{r.first.n ? num(r.offer) : '—'}</td>
                    {rate(r.offerRate, r.offerNum, r.offerDen)}
                    <td className="n strong">{r.final.n ? num(r.final.n) : '—'}</td>
                    <td className="n">{r.final.n ? num(r.final.pass) : '—'}</td>
                    <td className="n">{r.final.n ? num(r.final.decline) : '—'}</td>
                    {rate(r.final.rate, r.final.num, r.final.den)}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <p className="mid-note pad">
          割る人数が{d.smallRate}人未満の率は灰色です（少ない件数で率がぶれやすいため）。期間内に面接があれば、いまは担当していない面接官も出します。
          {d.unassigned > 0 && ` 面接官が入っていない1次面接：${num(d.unassigned)}件`}
        </p>
      </Card>
    </>
  );
}

/* =================== 候補者一覧 =================== */
export function ListPage({ q, onError }: Props) {
  const [view, setView] = useState('entry');
  const d = useMetric<List | Hidden>('midList', `${q}&view=${view}`, onError);
  return (
    <Card
      title={d && !d.suppressed ? `${d.views.find((v) => v.key === d.view)?.label}　${num(d.count)}人` : '候補者一覧'}
      note={d && !d.suppressed && d.count > d.max ? `新しい順に${d.max}人まで表示しています。絞り込みで対象を狭めてください` : undefined}
      flush
      aside={<Seg label="一覧の種類" value={view} onChange={setView} options={[['entry', 'エントリー全件'], ['offer', '内定者'], ['accept', '承諾者'], ['waiting', '返事待ち']]} />}
    >
      {!d ? (
        <Skel />
      ) : d.suppressed ? (
        <HiddenNote d={d} />
      ) : (
        <div className="mid-scroll tall">
          <table className="mid-t">
            <thead>
              <tr>
                <th>候補者ID</th>
                <th className="l">事業部</th>
                <th className="l">求人カテゴリ</th>
                <th className="l">経路</th>
                <th>{d.dateLabel}</th>
                <th className="l">いまの段階</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((o) => (
                <tr key={`${o.id}/${o.date}/${o.cat}`}>
                  <th className="n">{o.id}</th>
                  <td className="l">{o.dept}</td>
                  <td className="l">{o.cat}</td>
                  <td className="l">{o.route}</td>
                  <td className="n">{ymd(o.date)}</td>
                  <td className="l">{o.status}</td>
                </tr>
              ))}
              {!d.rows.length && (
                <tr>
                  <td colSpan={6} className="muted l">該当する人はいません</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="mid-note pad">氏名は出さず、候補者IDでATS（ジョブカン）の画面を開いて確認します。一覧は画面で見るだけで、ファイルへの書き出しはしません。</p>
    </Card>
  );
}

/* =================== 段階2：目標との比較 =================== */
function Locked({ stage, need, action }: { stage: number; need: string[]; action?: ReactNode }) {
  return (
    <div className="mid-locked">
      <span className="mid-stage big">段階{stage}　未入力</span>
      <h2>{stage === 2 ? '目標との比較' : '予算との比較'}は、次の情報を入れると表示されます</h2>
      <ul>
        {need.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      {action}
      <p className="mid-note">ATSのデータだけで出せる画面（段階1）は、ほかのタブで見られます。</p>
    </div>
  );
}

export function TargetPage({ q, onError, filtered, edit }: Props & { filtered: boolean; edit: EditProps }) {
  const d = useMetric<Target>('midTarget', q, onError);
  const [open, setOpen] = useState(false);
  if (!d) return <Skel h={600} />;
  const editor = open && (
    <TargetEditor
      clientId={edit.clientId}
      fy={edit.fy}
      fyLabel={edit.fyLabel}
      initial={d.available ? d.plan : undefined}
      depts={edit.depts}
      stages={edit.stages}
      onClose={() => setOpen(false)}
      onSaved={edit.onSaved}
    />
  );
  const button = edit.canEdit && (
    <button className="mid-edit" onClick={() => setOpen(true)}>
      {d.available ? '目標を直す' : `${d.fyLabel}の目標を入力する`}
    </button>
  );
  if (!d.available)
    return (
      <>
        <Locked stage={2} need={[`${d.fyLabel}の内定承諾の目標人数（事業部ごと）`, '段階ごとの目標通過率（任意。あると段階ごとの目標人数を出せます）']} action={button} />
        {editor}
      </>
    );
  const o = d.overall;
  const option: EChartsOption = {
    grid: { left: 36, right: 12, top: 30, bottom: 24 },
    legend: { top: 0, right: 0, itemWidth: 14, itemHeight: 8, textStyle: { color: MUTED, fontSize: 11 } },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: d.cumulative.map((c) => c.month), boundaryGap: false, axisTick: { show: false }, axisLabel: { color: MUTED }, axisLine: { lineStyle: { color: AXIS } } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: MUTED } },
    series: [
      { name: '目標（均等に配った場合）', type: 'line', data: d.cumulative.map((c) => c.target), symbol: 'none', lineStyle: { color: '#8A93A3', type: 'dashed', width: 1.5 }, itemStyle: { color: '#8A93A3' } },
      { name: '内定承諾（積み上げ）', type: 'line', data: d.cumulative.map((c) => c.actual), symbolSize: 6, lineStyle: { color: TEAL, width: 3 }, itemStyle: { color: TEAL }, areaStyle: { color: 'rgba(26,74,156,0.08)' } },
    ],
  };
  const behind = o.accepted < o.pace;
  return (
    <>
      {editor}
      <div className="mid-hero">
        {button && <div className="mid-edit-row">{button}<span className="mid-note">{d.planNote ? 'いまはダミーの目標です。保存すると入力した目標に置きかわります' : '保存した目標で計算しています'}</span></div>}
        <p className="mid-finding">
          {d.fyLabel}の目標 <b>{num(o.target)}人</b> に対して、いまの内定承諾は <b>{num(o.accepted)}人</b>（{pct(o.achievement)}）。年度の{pct(d.elapsed, 0)}が過ぎ、
          {behind ? (
            <>
              ペースより <b style={{ color: CORAL }}>{(o.pace - o.accepted).toFixed(1)}人</b> 遅れています
            </>
          ) : (
            <>ペースどおりに進んでいます</>
          )}
        </p>
        <div className="mid-kpis">
          <Kpi label="目標（内定承諾）" value={num(o.target)} unit="人" sub={d.planNote ? 'ダミーの目標' : '年度の目標'} />
          <Kpi label="内定承諾" value={num(o.accepted)} unit="人" sub={<>達成率 {pct(o.achievement)}</>} />
          <Kpi label="いまの時点の目安" value={o.pace.toFixed(1)} unit="人" sub={`目標 × 年度の経過（${pct(d.elapsed, 0)}）`} />
          <Kpi label="見込み" value={num(o.forecast)} unit="人" sub="選考中の人が前年度と同じ率で進んだ場合" />
          <Kpi label="足りない人数" value={num(o.shortage)} unit="人" sub={<span style={{ color: o.shortage ? CORAL : GOOD, fontWeight: 700 }}>{o.shortage ? '目標 − 見込み' : '見込みで目標に届きます'}</span>} />
        </div>
      </div>

      <div className="mid-grid2 stack">
        <Card title="事業部ごとの進捗" note="棒は達成率、縦の線はいまの時点の目安" flush>
          <div className="mid-scroll">
            <table className="mid-t">
              <thead>
                <tr>
                  <th>事業部</th>
                  <th>目標</th>
                  <th>内定承諾</th>
                  <th className="bar-col wide">達成率</th>
                  <th>見込み</th>
                  <th>足りない</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) =>
                  r.suppressed ? (
                    <tr key={r.dept}>
                      <th>{r.dept}</th>
                      <td className="n">{num(r.target)}</td>
                      <td colSpan={4} className="muted">少人数のため伏せています</td>
                    </tr>
                  ) : (
                    <tr key={r.dept}>
                      <th>{r.dept}</th>
                      <td className="n">{num(r.target)}</td>
                      <td className="n strong">{num(r.accepted)}</td>
                      <td className="bar-col wide">
                        <span className="mid-prog">
                          <i style={{ width: `${Math.min(100, r.achievement ?? 0)}%`, background: r.accepted >= r.pace ? TEAL : CORAL }} />
                          <b style={{ left: `${Math.min(100, (r.pace / r.target) * 100)}%` }} />
                        </span>
                        <small>{pct(r.achievement, 0)}</small>
                      </td>
                      <td className="n">{num(r.forecast)}</td>
                      <td className="n" style={{ color: r.shortage ? CORAL : GOOD, fontWeight: 700 }}>
                        {r.shortage ? `${num(r.shortage)}人` : '0'}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="内定承諾の積み上げ" note="点線は、年間の目標を12か月に均等に配った場合">
          <Chart option={option} height={280} label="内定承諾の積み上げと目標" />
        </Card>
      </div>

      <Card title="段階ごとの目標人数" note="内定承諾の目標から、目標の通過率で前の段階へさかのぼって出した人数。「いまの目安」は年度の経過分" flush>
        <div className="mid-scroll">
          <table className="mid-t">
            <thead>
              <tr>
                <th>段階</th>
                <th>目標の通過率</th>
                <th>実際の通過率</th>
                <th>年間の目標</th>
                <th>いまの目安</th>
                <th>実際</th>
                <th>差</th>
              </tr>
            </thead>
            <tbody>
              {d.stages.map((s) => (
                <tr key={s.key}>
                  <th>{s.label}</th>
                  <td className="n muted">{s.targetRate === null ? '—' : `${s.targetRate}%`}</td>
                  <td className="n" style={{ color: s.targetRate !== null && s.actualRate !== null && s.actualRate < s.targetRate ? CORAL : INK, fontWeight: 700 }}>
                    {pct(s.actualRate)}
                  </td>
                  <td className="n">{num(s.target)}</td>
                  <td className="n">{num(s.targetToDate)}</td>
                  <td className="n strong">{num(s.actual)}</td>
                  <td className="n">
                    <Delta v={s.gap} unit="人" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mid-note pad">
          {filtered && '事業部などで絞り込むと、選んだ事業部の目標だけで計算します。'}
          {d.planNote}
        </p>
      </Card>
    </>
  );
}

/* =================== 段階3：予算 =================== */
export function BudgetPage({ q, onError, filtered, edit }: Props & { filtered: boolean; edit: EditProps }) {
  const d = useMetric<Budget>('midBudget', q, onError);
  const [open, setOpen] = useState(false);
  const [axis, setAxis] = useState<'media' | 'routeType'>('media');
  const [level, setLevel] = useState<'major' | 'minor'>('minor');
  const [shown, setShown] = useState<string[] | null>(null);
  const [sortKey, setSortKey] = useState<string>('group');
  const [dir, setDir] = useState<1 | -1>(1);
  const ready = d && !d.suppressed && d.available ? d : null;
  const units = ready?.units ?? [];
  const visible = shown ?? units.filter((u) => u.show).map((u) => u.stage);

  const lines = useMemo(() => {
    if (!ready) return [] as BudgetLine[];
    const list = [...ready.tables[axis === 'routeType' ? 'routeType' : level]];
    const val = (l: BudgetLine) => {
      if (sortKey === 'cost') return l.cost;
      const i = units.findIndex((u) => u.stage === sortKey);
      return i >= 0 ? (l.units[i] ?? Infinity) : 0;
    };
    if (sortKey === 'group') list.sort((a, b) => a.group.localeCompare(b.group, 'ja') * dir || b.cost - a.cost);
    else list.sort((a, b) => (val(a) - val(b)) * dir);
    return list;
  }, [ready, axis, level, sortKey, dir]);

  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <div className="mid-empty">予算は、費用を見られる権限の人だけが見られます</div>;
  const editor = open && (
    <BudgetEditor
      clientId={edit.clientId}
      fy={edit.fy}
      fyLabel={edit.fyLabel}
      initial={d.available ? d.plan : undefined}
      routes={edit.routes}
      stages={edit.stages}
      onClose={() => setOpen(false)}
      onSaved={edit.onSaved}
    />
  );
  const button = edit.canEdit && (
    <button className="mid-edit" onClick={() => setOpen(true)}>
      {d.available ? '予算を直す' : `${d.fyLabel}の予算を入力する`}
    </button>
  );
  if (!d.available)
    return (
      <>
        <Locked stage={3} need={[`${d.fyLabel}の全体予算`, '媒体ごとの費用（媒体名と大項目）', '媒体以外の費用（採用代行・人件費など。任意）', '表示する単価と目標単価（任意）']} action={button} />
        {editor}
      </>
    );

  const k = d.kpi;
  const over = (k.rate ?? 0) > 100;
  const pie = (title: string, list: { label: string; value: number; pct: number | null }[]): EChartsOption => ({
    color: PIE,
    tooltip: { trigger: 'item', formatter: (p: unknown) => { const x = p as { name: string; value: number; percent: number }; return `${x.name}<br/>${man(x.value)}（${x.percent}%）`; } },
    series: [{ type: 'pie', radius: ['48%', '78%'], center: ['50%', '50%'], data: list.map((x) => ({ name: x.label, value: x.value })), label: { show: false }, itemStyle: { borderColor: '#fff', borderWidth: 2 } }],
    aria: { enabled: true, label: { description: title } },
  });
  const pies: [string, (typeof d.pies)['major']][] = [
    ['大項目別', d.pies.major],
    ['媒体別', d.pies.minor],
    ['費目別', d.pies.kind],
  ];
  const cols = units.map((u, i) => ({ ...u, i })).filter((u) => visible.includes(u.stage));
  const head = (key: string, label: string) => (
    <th>
      <button
        className="mid-th-btn"
        onClick={() => {
          if (sortKey === key) setDir((x) => (x === 1 ? -1 : 1));
          else {
            setSortKey(key);
            setDir(key === 'cost' ? -1 : 1);
          }
        }}
      >
        {label}
        {sortKey === key ? (dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
  const groupCounts = new Map<string, number>();
  if (axis === 'media' && level === 'minor' && sortKey === 'group') for (const l of lines) groupCounts.set(l.group, (groupCounts.get(l.group) ?? 0) + 1);
  const seen = new Set<string>();
  return (
    <>
      {editor}
      {button && (
        <div className="mid-edit-row">
          {button}
          <span className="mid-note">{d.planNote ? 'いまはダミーの予算です。保存すると入力した予算に置きかわります' : '保存した予算で計算しています'}</span>
        </div>
      )}
      <div className="mid-budget-kpis">
        <Kpi label="全体予算" value={man(k.budget)} sub={d.fyLabel} />
        <Kpi label="かかった費用" value={man(k.spent)} sub="媒体費＋媒体以外の費用" />
        <div className="mid-kpi">
          <span className="mid-lab">消化率</span>
          <span className="n mid-kpi-v" style={{ color: over ? CORAL : INK }}>
            {pct(k.rate)}
          </span>
          <span className="mid-prog">
            <i style={{ width: `${Math.min(100, k.rate ?? 0)}%`, background: over ? CORAL : TEAL }} />
          </span>
        </div>
        <Kpi label="残り" value={man(Math.max(0, k.left))} sub={over ? <span style={{ color: CORAL, fontWeight: 700 }}>{man(-k.left)} 超えています</span> : '予算 − かかった費用'} />
      </div>

      <Card title="費用の内訳">
        <div className="mid-pies">
          {pies.map(([title, list]) => (
            <div key={title} className="mid-pie">
              <div className="mid-pie-chart">
                <Chart option={pie(title, list)} height={170} label={`費用の内訳（${title}）`} />
                <span className="mid-pie-title">{title}</span>
              </div>
              <ul>
                {list.slice(0, 6).map((x, i) => (
                  <li key={x.label}>
                    <i style={{ background: PIE[i % PIE.length] }} />
                    <span>{x.label}</span>
                    <span className="n">{pct(x.pct, 0)}</span>
                  </li>
                ))}
                {list.length > 6 && <li className="muted">ほか{list.length - 6}件</li>}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title={axis === 'media' ? (level === 'minor' ? '媒体別の単価' : '大項目別の単価') : '経路の種類別の単価'}
        note="単価は「費用 ÷ その段階まで進んだ人数」。目標単価を超えたものは橙色。見出しを押すと並び替えます"
        flush
        aside={
          <div className="mid-ctrls">
            <Seg label="軸" value={axis} onChange={setAxis} options={[['media', '媒体別'], ['routeType', '経路の種類別']]} />
            {axis === 'media' && <Seg label="細かさ" value={level} onChange={setLevel} options={[['major', '大項目'], ['minor', '媒体名']]} />}
          </div>
        }
      >
        <div className="mid-chips" role="group" aria-label="表示する単価">
          <span className="mid-lab">表示する単価</span>
          {units.map((u) => (
            <button key={u.stage} aria-pressed={visible.includes(u.stage)} onClick={() => setShown(visible.includes(u.stage) ? visible.filter((s) => s !== u.stage) : [...visible, u.stage])}>
              {u.label}
            </button>
          ))}
        </div>
        <div className="mid-scroll">
          <table className="mid-t budget">
            <thead>
              <tr>
                {axis === 'media' && level === 'minor' && head('group', '大項目')}
                {head('group', axis === 'media' ? (level === 'minor' ? '媒体名' : '大項目') : '経路の種類')}
                {head('cost', '費用')}
                {cols.map((c) => (
                  <th key={c.stage} colSpan={1}>
                    <button
                      className="mid-th-btn"
                      onClick={() => {
                        setDir(sortKey === c.stage ? (dir === 1 ? -1 : 1) : 1);
                        setSortKey(c.stage);
                      }}
                    >
                      {c.label}
                      {sortKey === c.stage ? (dir === 1 ? ' ▲' : ' ▼') : ''}
                    </button>
                    <small>{c.target ? `目標 ${yen(c.target)}` : c.scope === 'media' ? '媒体費だけ' : ' '}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const firstOfGroup = !seen.has(l.group);
                seen.add(l.group);
                const span = groupCounts.get(l.group);
                return (
                  <tr key={`${l.group}/${l.name}`} className={span && firstOfGroup ? 'group-start' : ''}>
                    {axis === 'media' && level === 'minor' && (span ? firstOfGroup && <th rowSpan={span}>{l.group}</th> : <th>{l.group}</th>)}
                    <th className={axis === 'media' && level === 'minor' ? 'sub' : ''}>{l.name}</th>
                    <td className="n">{man(l.cost)}</td>
                    {cols.map((c) => {
                      const v = l.units[c.i];
                      const bad = c.target !== null && v !== null && v > c.target;
                      return (
                        <td key={c.stage} className="n" style={{ color: bad ? CORAL : INK, fontWeight: bad ? 700 : 400 }}>
                          {yen(v)}
                          <small>{num(l.counts[c.i])}人</small>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="total">
                {axis === 'media' && level === 'minor' && <th />}
                <th>全体</th>
                <td className="n">{man(d.total.cost)}</td>
                {cols.map((c) => (
                  <td key={c.stage} className="n">
                    {yen(d.total.units[c.i])}
                    <small>{num(d.total.counts[c.i])}人</small>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mid-note pad">
          {d.allocNote}。全体の行は、費用のかからない経路（直接応募など）から来た人も含めた単価です。
          媒体以外の費用：{d.others.map((o) => `${o.label} ${man(o.cost)}（${o.link}）`).join('、')}。
          {filtered && ' 費用は会社全体でかかるため、事業部などの絞り込みはこの画面にはかけていません（年度だけで数えます）。'}
          {d.planNote && ` ${d.planNote}`}
        </p>
      </Card>
    </>
  );
}

/* =================== オプション：学歴（偏差値） =================== */
export function EducationPage({ q, onError }: Props) {
  const d = useMetric<Education | Hidden>('midEducation', q, onError);
  if (!d) return <Skel h={600} />;
  if (d.suppressed) return <HiddenNote d={d} />;
  const all = d.total.rate;
  const cov = d.coverage;
  const table = (title: string, note: string, rows: EduRow[]) => {
    const max = Math.max(...rows.map((r) => r.counts?.[0] ?? 0), 1);
    return (
      <Card title={title} note={note} flush>
        <div className="mid-scroll">
          <table className="mid-t">
            <thead>
              <tr>
                <th>{title.replace(/ごと.*/, '')}</th>
                {d.columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
                <th className="bar-col" />
                <th>エントリー→内定</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                r.suppressed ? (
                  <tr key={r.label}>
                    <th>{r.label}</th>
                    <td colSpan={d.columns.length + 2} className="muted">少人数のため伏せています</td>
                  </tr>
                ) : (
                  <tr key={r.label} className={r.label.includes('無い') || r.label.includes('なし') ? 'muted-row' : ''}>
                    <th>{r.label}</th>
                    {r.counts!.map((v, i) => (
                      <td key={i} className={`n${i === 0 ? ' strong' : ''}`}>
                        {num(v)}
                      </td>
                    ))}
                    <td className="bar-col">
                      <span className="mini-bar sand" style={{ width: `${((r.counts![0] ?? 0) / max) * 100}%` }} />
                    </td>
                    <td className="n" title={frac(r.num, r.den)} style={rateTone(r.rate ?? null, all, r.den ?? 0, 50)}>
                      {pct(r.rate, 2)}
                    </td>
                  </tr>
                ),
              )}
              <tr className="total">
                <th>全体</th>
                {d.total.counts.map((v, i) => (
                  <td key={i} className="n">
                    {num(v)}
                  </td>
                ))}
                <td />
                <td className="n">{pct(all, 2)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    );
  };
  return (
    <>
      <div className="mid-hero">
        <p className="mid-finding">
          学校名を偏差値表（外部データ・{num(d.tableRows)}校）と結び、学歴の軸で歩留まりを見ます。結べたのは学校名のある人の <b>{pct(cov.rate)}</b>
          （{num(cov.matched)} / {num(cov.withSchool)}人）
        </p>
        <p className="mid-note">
          偏差値表に無い学校が {num(cov.missingSchools)}校あります。表に足して取り込み直すと、ここに入ります。学校名の無い人：{num(cov.total - cov.withSchool)}人。
        </p>
      </div>
      {table('偏差値帯ごとの歩留まり', `エントリー→内定は全体（${pct(all, 2)}）より高いと青緑、半分未満は橙`, d.byBand)}
      {table('大学群ごとの歩留まり', '人数の多い順', d.byGroup)}
    </>
  );
}

// 中途の型のほかの画面（リードタイム・パターンごとの進み方）でも使う部品
export { AXIS, Card, CORAL, days, Delta, GOOD, GRID, HiddenNote, INK, MUTED, num, pct, PIE, SAND, Seg, Skel, TEAL, useMetric };
