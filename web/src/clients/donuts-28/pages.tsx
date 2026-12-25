import type { EChartsOption } from 'echarts';
import { useMemo } from 'react';
import Chart from '../../Chart';
import CountUp from '../../CountUp';
import { num, pct, Skeleton, ym } from '../../selection/parts';
import { FlowStrip, Section, StageTables, useMetric } from './parts';
import type { NgJobs, NgOptions, NgOverview, NgPersons, NgStudents, NgTable, PersonLine } from './types';

const NAVY = '#0B2F6E';
// 経路の色：隣どうしの明るさが大きく変わる順に並べる
const PIE = ['#1A4A9C', '#14B8A6', '#7DD3FC', '#0B2F6E', '#8FD9CF', '#4F83CC', '#0F766E', '#B8C0CC', '#C7DCF7', '#64748B'];

type PageProps = { q: string; opts: NgOptions; onError: (m: string) => void };

/* ---------- 選考状況 ---------- */
export function OverviewPage(p: PageProps & { open: Set<string>; canOpen: (k: string) => boolean; onToggle: (k: string) => void }) {
  const d = useMetric<NgOverview>('ngOverview', p.q, p.onError);
  if (!d) return <Skeleton height={520} />;
  const active = d.ends.find((e) => e.label === '選考中')?.count ?? 0;
  const sum = d.ends.reduce((n, e) => n + e.count, 0);
  return (
    <>
      <div className="ng-cards">
        {d.cards.map((c) => {
          const diff = c.count - c.prev;
          return (
            <div key={c.key} className="ng-card ng-kpi">
              <div className="ng-kpi-label">{c.label}</div>
              <div className="ng-kpi-num">
                <CountUp value={c.count} />
                <span>人</span>
              </div>
              <div className="ng-kpi-sub">
                <b className={diff > 0 ? 'up' : ''}>{diff > 0 ? `▲ ${num(diff)}人` : '増減なし'}</b>30日前比
              </div>
            </div>
          );
        })}
      </div>

      <Section
        title="選考フロー"
        aside={
          <span className="ng-legend">
            <i className="wait" />
            待っている人<i className="before" />
            参加前<i className="hi" />
            率70%以上
          </span>
        }
      >
        <FlowStrip flow={d.flow} order={p.opts.stages} phases={p.opts.phases} small={p.opts.smallRate} open={p.open} canOpen={p.canOpen} onToggle={p.onToggle} />
        {d.poolOnly > 0 && <p className="ng-note">エントリーには、イベント案内などの求人だけの人 {num(d.poolOnly)}人を含みます（書類から先の人数と率には入れていません）。</p>}
      </Section>

      <div className="ng-two">
        <Section title="いま止まっている人">
          <div className="ng-card ng-tbl plain">
            {d.stuck.length ? (
              <table>
                <thead>
                  <tr>
                    <th>段階</th>
                    <th>待っていること</th>
                    <th className="n">人数</th>
                    <th className="n">日数の中央値</th>
                    <th className="n">14日超</th>
                  </tr>
                </thead>
                <tbody>
                  {d.stuck.map((s) => (
                    <tr key={s.key}>
                      <th>{s.stage}</th>
                      <td>{s.label}</td>
                      <td className="n strong">{num(s.count)}</td>
                      <td className="n">{s.median === null ? '—' : `${s.median}日`}</td>
                      <td className="n">{s.over14 > 0 ? <span className="ng-over">{num(s.over14)}人</span> : '0人'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="ng-empty">選考中の人はいません</div>
            )}
          </div>
        </Section>
        <Section title="いまの状態">
          <div className="ng-card ng-ends">
            <div className="ng-ends-top">
              選考中 <b>{num(active)}</b>人
            </div>
            {d.ends.map((e) => (
              <div key={e.label} className="ng-end">
                <span>{e.label}</span>
                <div>
                  <i className={`e-${e.label}`} style={{ width: `${sum ? (e.count / sum) * 100 : 0}%` }} />
                </div>
                <b>{num(e.count)}</b>
              </div>
            ))}
          </div>
        </Section>
      </div>

      <div className="ng-two wide">
        <Section title="エントリーの推移">
          <Trend d={d} />
        </Section>
        <Section title="エントリーの内訳（経路）">
          <Routes d={d} />
        </Section>
      </div>
    </>
  );
}

function Trend({ d }: { d: NgOverview }) {
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 900,
      grid: { left: 40, right: 20, top: 28, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: (v) => `${v}人` },
      xAxis: { type: 'category', data: d.trend.map((t) => ym(t.month).replace(/^\d+年/, '')), axisTick: { show: false }, axisLine: { lineStyle: { color: '#C9D0DB' } }, axisLabel: { color: '#5B6474', fontSize: 11 } },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#EDF0F4' } }, axisLabel: { color: '#6B7484', fontSize: 11 } },
      series: [
        {
          type: 'line',
          name: 'エントリー',
          data: d.trend.map((t) => t.count),
          symbol: 'circle',
          symbolSize: 8,
          label: { show: true, position: 'top', color: NAVY, fontWeight: 700, fontSize: 12 },
          lineStyle: { width: 3, color: NAVY },
          itemStyle: { color: NAVY },
          areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(15,163,154,0.20)' }, { offset: 1, color: 'rgba(15,163,154,0)' }] } },
        },
      ],
    }),
    [d],
  );
  const diff = d.last30.count - d.last30.prev;
  return (
    <div className="ng-card">
      <div className="ng-mini">
        直近30日 <b>{num(d.last30.count)}</b>人
        <span className={diff >= 0 ? 'up' : 'down'}>
          その前の30日より {diff >= 0 ? '＋' : '−'}
          {num(Math.abs(diff))}人
        </span>
      </div>
      <Chart option={option} height={260} label="月ごとのエントリー数" />
    </div>
  );
}

function Routes({ d }: { d: NgOverview }) {
  const total = d.routes.reduce((n, r) => n + r.count, 0);
  const option = useMemo<EChartsOption>(
    () => ({
      animationDuration: 900,
      color: PIE,
      tooltip: { trigger: 'item', formatter: '{b}：{c}人（{d}%）' },
      series: [
        {
          type: 'pie',
          radius: ['58%', '84%'],
          center: ['50%', '50%'],
          label: { show: false },
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
          data: d.routes.map((r) => ({ name: r.name, value: r.count })),
        },
      ],
      graphic: { type: 'text', left: 'center', top: 'middle', style: { text: `${num(total)}人`, fontSize: 18, fontWeight: 700, fill: '#111827', fontFamily: 'Inter, sans-serif' } },
    }),
    [d, total],
  );
  return (
    <div className="ng-card ng-routes">
      <Chart option={option} height={220} label="エントリーの経路の内訳" />
      <ul>
        {d.routes.map((r, i) => (
          <li key={r.name}>
            <i style={{ background: PIE[i % PIE.length] }} />
            <span>{r.name}</span>
            <b>{num(r.count)}</b>
            <small>{total ? `${((r.count / total) * 100).toFixed(1)}%` : '—'}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- 歩留まり・時期別 ---------- */
export function MonthlyPage({ q, opts, onError }: PageProps) {
  const d = useMetric<NgTable>('ngMonthly', q, onError);
  if (!d) return <Skeleton height={520} />;
  return (
    <Section title="エントリー月ごとの人数と歩留まり">
      <StageTables first="エントリー月" stages={d.stages} groups={d.groups} total={d.total} small={opts.smallRate} label={(g) => (/^\d{4}-\d{2}$/.test(g.label) ? ym(g.label) : g.label)} />
    </Section>
  );
}

/* ---------- 経路別 ---------- */
export function RoutesPage({ q, opts, onError }: PageProps) {
  const d = useMetric<NgTable>('ngRoutes', q, onError);
  if (!d) return <Skeleton height={520} />;
  return (
    <Section title="経路ごとの人数と歩留まり">
      <StageTables first="経路" stages={d.stages} groups={d.groups} total={d.total} small={opts.smallRate} />
    </Section>
  );
}

/* ---------- 職種別 ---------- */
export function JobsPage({ q, opts, onError }: PageProps) {
  const d = useMetric<NgJobs>('ngJobs', q, onError);
  if (!d) return <Skeleton height={520} />;
  return (
    <>
      <Section title="職種ごとの人数と歩留まり">
        <StageTables first="職種" stages={d.stages} groups={d.groups} total={d.total} small={opts.smallRate} />
      </Section>
      {d.areas.length > 1 && (
        <Section title="拠点ごとの人数と歩留まり">
          <StageTables first="拠点" stages={d.stages} groups={d.areas} total={d.total} small={opts.smallRate} />
        </Section>
      )}
    </>
  );
}

/* ---------- 面接官別（上長以上） ---------- */
export function PersonsPage({ q, opts, onError }: PageProps) {
  const d = useMetric<NgPersons>('ngPerson', q, onError);
  if (!d) return <Skeleton height={520} />;
  if (!d.stages.length) return <div className="ng-card ng-empty ng-sec">条件に合う面接がありません</div>;
  const line = (r: PersonLine, total?: boolean) => {
    const small = r.rate.den < opts.smallRate;
    return (
      <tr key={r.label} className={total ? 'total' : ''}>
        <th>{r.label}</th>
        <td className="n">{num(r.assigned)}</td>
        <td className="n">{num(r.attend)}</td>
        <td className="n">{num(r.waiting)}</td>
        <td className="n">{num(r.pass)}</td>
        <td className="n">
          <span className={small ? 'ng-small' : ''}>{pct(r.rate.v)}</span> <small>{num(r.rate.num)}/{num(r.rate.den)}</small>
        </td>
        <td className="n">{num(r.offer)}</td>
        <td className="n">{num(r.accept)}</td>
      </tr>
    );
  };
  return (
    <>
      {d.stages.map((s) => (
        <Section key={s.key} title={s.label}>
          <div className="ng-card ng-tbl plain">
            <table>
              <thead>
                <tr>
                  <th>面接官</th>
                  <th className="n">担当</th>
                  <th className="n">参加</th>
                  <th className="n">結果待ち</th>
                  <th className="n">合格</th>
                  <th className="n">合格率</th>
                  <th className="n">うち内定</th>
                  <th className="n">うち内定承諾</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => line(r))}
                {line(s.total, true)}
              </tbody>
            </table>
          </div>
          {s.noName > 0 && <p className="ng-note">面接官の名前が入っていない人が {num(s.noName)}人います（総計にだけ入れています）。</p>}
        </Section>
      ))}
    </>
  );
}

/* ---------- 学生別 ---------- */
export function StudentsPage({ q, opts, onError }: PageProps) {
  const d = useMetric<NgStudents>('ngStudents', q, onError);
  if (!d) return <Skeleton height={520} />;
  return (
    <>
      <Section title="大学群ごとの人数と歩留まり">
        <StageTables first="大学群" stages={d.stages} groups={d.groups} total={d.total} small={opts.smallRate} />
      </Section>
      <Section title="エリア（都道府県）ごとの人数と歩留まり">
        <StageTables first="都道府県" stages={d.stages} groups={d.prefs} total={d.total} small={opts.smallRate} />
      </Section>
      <Section title={d.schoolCount > d.schools.length ? `学校ごと（人数の多い${d.schools.length}校／${d.schoolCount}校）` : '学校ごと'}>
        <StageTables first="学校名" stages={d.stages} groups={d.schools} total={d.total} small={opts.smallRate} />
      </Section>
    </>
  );
}
