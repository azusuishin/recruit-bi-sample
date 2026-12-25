import { type ReactNode, useEffect, useState } from 'react';
import { api } from '../../api';
import CountUp from '../../CountUp';
import { HeadLabel, num, pct } from '../../selection/parts';
import type { Group, NgOverview, Phase, Rate, Stage } from './types';

/** 指標1つ分を取ってくる。条件が変わったら取り直す（前の数字は残したまま差し替える） */
export function useMetric<T>(metric: string, q: string, onError: (m: string) => void): T | undefined {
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

export function Section(p: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="ng-sec">
      <div className="ng-sec-head">
        <h2>{p.title}</h2>
        {p.aside}
      </div>
      {p.children}
    </section>
  );
}

const title = (name: string, r: Rate, base: string | null) => `${name}：${num(r.num)}人 ÷ ${num(r.den)}人（母数は「${base}」の人。待っている人の扱いは「率の母数」の設定による）`;

/** 率。母数が少ないものは灰色にする */
export function RateText({ r, small, stage }: { r: Rate | null; small: number; stage: Stage }) {
  if (!r) return null;
  return (
    <span className={r.den < small ? 'ng-small' : ''} title={title(stage.rate, r, stage.base)}>
      {pct(r.v)}
    </span>
  );
}

/** 選考フロー：左から右へ、段階ごとの人数・率・待ちの人数。まとまりの名前を押すと細かい段階が開く */
export function FlowStrip(p: { flow: NgOverview['flow']; order: Stage[]; phases: Phase[]; small: number; open: Set<string>; canOpen: (phase: string) => boolean; onToggle: (phase: string) => void }) {
  const { stages, waits } = p.flow;
  const bands = p.phases.map((ph) => ({ ...ph, list: stages.filter((s) => s.phase === ph.key) })).filter((b) => b.list.length);
  // 待ちは、その人たちが人数に入っている段階の下に出す。出していない段階の待ちは、1つ手前に出ている段階の下に、段階の名前を付けて出す
  const order = p.order.map((s) => s.key);
  const waitsOf = (key: string) => {
    const from = order.indexOf(key);
    const next = stages[stages.findIndex((s) => s.key === key) + 1];
    const to = next ? order.indexOf(next.key) : order.length;
    return waits
      .filter((w) => w.count > 0 && order.indexOf(w.under) >= from && order.indexOf(w.under) < to)
      .map((w) => ({ ...w, label: w.under === key ? w.label : `${p.order[order.indexOf(w.under)].label.split('-')[0]}-${w.label}` }));
  };
  return (
    <div className="ng-card ng-flow">
      {bands.map((b) => (
        <div key={b.key} className="ng-band" style={{ flexGrow: b.list.length, minWidth: b.list.length * 51 }}>
          <button className={`ng-phase${p.open.has(b.key) ? ' open' : ''}`} disabled={!p.canOpen(b.key)} aria-expanded={p.open.has(b.key)} onClick={() => p.onToggle(b.key)}>
            {b.label}
            {p.canOpen(b.key) && <span aria-hidden="true">{p.open.has(b.key) ? '−' : '＋'}</span>}
          </button>
          <div className="ng-band-stages">
            {b.list.map((s) => (
              <div key={s.key} className="ng-stage">
                <div className="ng-stage-label">
                  <HeadLabel text={s.label} />
                </div>
                <div className="ng-stage-num">
                  <CountUp value={s.count} />
                </div>
                <div className="ng-stage-rate">
                  {s.rate && (
                    <>
                      <span className={`ng-chip${s.rate.den < p.small ? ' small' : (s.rate.v ?? 0) >= 70 ? ' hi' : ''}`} title={title(s.rateLabel, s.rate, s.base)}>
                        {pct(s.rate.v)}
                      </span>
                      <small>
                        {num(s.rate.num)}/{num(s.rate.den)}
                      </small>
                    </>
                  )}
                </div>
                <div className="ng-waits">
                  {waitsOf(s.key).map((w) => (
                    <div key={w.key} className={`ng-wait${/参加前/.test(w.label) ? ' before' : ''}`}>
                      <span>{w.label}</span>
                      <b>{num(w.count)}</b>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const heat = (v: number, max: number, rgb: string) => {
  const a = max > 0 ? 0.03 + (v / max) * 0.42 : 0;
  return { background: `rgba(${rgb},${a.toFixed(2)})` };
};

/** 人数の表と率の表を縦に並べる。中に内訳がある行は、押すと開く */
export function StageTables(p: { first: string; stages: Stage[]; groups: Group[]; total: Group; small: number; label?: (g: Group) => string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const name = (g: Group) => (p.label ? p.label(g) : g.label);
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const rows = p.groups.flatMap((g) => [{ g, child: false }, ...(open.has(g.label) ? (g.children ?? []).map((c) => ({ g: c, child: true })) : [])]);
  const max = p.stages.map((_, i) => Math.max(0, ...p.groups.map((g) => g.counts[i])));
  const rateCols = p.stages.map((s, i) => ({ s, i })).filter(({ i }) => p.total.rates[i]);
  const head = (g: Group, child: boolean) => (
    <th className={child ? 'child' : ''} title={name(g)}>
      {g.children?.length ? (
        <button className="ng-fold" aria-expanded={open.has(g.label)} onClick={() => toggle(g.label)}>
          <i aria-hidden="true">{open.has(g.label) ? '−' : '＋'}</i>
          {name(g)}
        </button>
      ) : (
        name(g)
      )}
    </th>
  );
  if (!p.groups.length) return <div className="ng-card ng-empty">条件に合う人がいません</div>;
  return (
    <div className="ng-stack">
      <div className="ng-card ng-tbl">
        <table>
          <thead>
            <tr>
              <th>{p.first}</th>
              {p.stages.map((s) => (
                <th key={s.key} className="n">
                  <HeadLabel text={s.label} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ g, child }, r) => (
              <tr key={r} className={child ? 'child' : ''}>
                {head(g, child)}
                {g.counts.map((c, i) => (
                  <td key={i} className="n" style={child ? undefined : heat(c, max[i], '26,74,156')}>
                    {num(c)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="total">
              <th>総計</th>
              {p.total.counts.map((c, i) => (
                <td key={i} className="n">
                  {num(c)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="ng-card ng-tbl rates">
        <table>
          <thead>
            <tr>
              <th>{p.first}</th>
              {rateCols.map(({ s }) => (
                <th key={s.key} className="n">
                  <HeadLabel text={s.rate} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows, { g: p.total, child: false }].map(({ g, child }, r) => (
              <tr key={r} className={g === p.total ? 'total' : child ? 'child' : ''}>
                {g === p.total ? <th>総計</th> : head(g, child)}
                {rateCols.map(({ s, i }) => {
                  const x = g.rates[i];
                  const small = !x || x.den < p.small;
                  return (
                    <td key={i} className="n" style={g === p.total || child || small ? undefined : heat(x!.v ?? 0, 100, '15,163,154')}>
                      <RateText r={x} small={p.small} stage={s} />
                      {x && x.den > 0 && (
                        <small>
                          {num(x.num)}/{num(x.den)}
                        </small>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
